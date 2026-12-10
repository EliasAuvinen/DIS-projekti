/**
 * Backend configuration, read once from environment variables and validated with zod.
 *
 * Defaults point at the ports published on 127.0.0.1 by docker-compose.yml, so the backend can run
 * on the host with `npm run dev`. Inside Docker, docker-compose.yml overrides them with container hostnames.
 */
import { z } from 'zod';

const booleanFromString = z
  .enum(['true', 'false', '1', '0'])
  .default('false')
  .transform((value) => value === 'true' || value === '1');

const environmentSchema = z.object({
  PORT: z.coerce.number().int().positive().default(4000),
  DEMO_FEATURES: booleanFromString,

  // PostgreSQL: one primary + one standby per regional shard.
  POSTGRES_USER: z.string().default('nordflix'),
  POSTGRES_PASSWORD: z.string().default('nordflix_dev_pw'),
  POSTGRES_DB: z.string().default('nordflix'),
  PG_FI_PRIMARY: z.string().default('localhost:5432'),
  PG_FI_STANDBY: z.string().default('localhost:5433'),
  PG_SE_PRIMARY: z.string().default('localhost:5442'),
  PG_SE_STANDBY: z.string().default('localhost:5443'),

  // From the host only one node is reachable by name, hence directConnection by default.
  MONGO_URL: z.string().default('mongodb://localhost:27017/?directConnection=true'),
  MONGO_DB: z.string().default('nordflix'),

  CASSANDRA_CONTACT_POINTS: z.string().default('localhost:9042'),
  CASSANDRA_DC: z.string().default('dc_nordic'),
  CASSANDRA_KEYSPACE: z.string().default('nordflix'),

  // MinIO: internal endpoints for uploads/health, public URLs for presigned links the browser opens.
  MINIO_ROOT_USER: z.string().default('nordflixadmin'),
  MINIO_ROOT_PASSWORD: z.string().default('minio_dev_pw'),
  MINIO_BUCKET: z.string().default('media'),
  MINIO_A_URL: z.string().url().default('http://localhost:9000'),
  MINIO_B_URL: z.string().url().default('http://localhost:9010'),
  MINIO_A_PUBLIC_URL: z.string().url().default('http://localhost:9000'),
  MINIO_B_PUBLIC_URL: z.string().url().default('http://localhost:9010'),
  PRESIGNED_URL_TTL_SECONDS: z.coerce.number().int().positive().default(600),

  // Keycloak: tokens are issued for the public URL; keys may be fetched over the Docker network.
  KC_HOSTNAME: z.string().url().default('http://localhost:8080'),
  KEYCLOAK_REALM: z.string().default('nordflix'),
  KEYCLOAK_JWKS_URL: z.string().url().optional(),
  KEYCLOAK_AUDIENCE: z.string().default('nordflix-api'),

  // Seed only: file with the demo users shared with the Keycloak realm generator.
  DEMO_USERS_FILE: z.string().default('../infra/keycloak/demo-users.json'),
});

export type Config = ReturnType<typeof loadConfig>;

/**
 * Parses and validates the environment.
 * @param environment - variables to read (defaults to `process.env`)
 * @returns the typed configuration
 * @throws if a variable has an invalid value
 */
export function loadConfig(environment: NodeJS.ProcessEnv = process.env) {
  const parsed = environmentSchema.parse(environment);
  const issuer = `${parsed.KC_HOSTNAME.replace(/\/$/, '')}/realms/${parsed.KEYCLOAK_REALM}`;
  return {
    ...parsed,
    keycloakIssuer: issuer,
    keycloakJwksUrl: parsed.KEYCLOAK_JWKS_URL ?? `${issuer}/protocol/openid-connect/certs`,
    cassandraContactPoints: parsed.CASSANDRA_CONTACT_POINTS.split(',').map((point) => point.trim()),
  };
}

export const config = loadConfig();
