/**
 * Entry point of the Nordflix API: creates the app with the real Keycloak verifier, listens on PORT,
 * and closes database connections on SIGTERM/SIGINT (docker compose stop).
 */
import { createApp } from './app.js';
import { createTokenVerifier } from './auth/keycloak.js';
import { config } from './config.js';
import { closeCassandra } from './db/cassandra.js';
import { closeMongo } from './db/mongo.js';
import { closePostgres } from './db/postgres.js';

const verifyToken = createTokenVerifier({
  jwksUrl: config.keycloakJwksUrl,
  issuer: config.keycloakIssuer,
  audience: config.KEYCLOAK_AUDIENCE,
});

const app = createApp({ verifyToken, demoFeatures: config.DEMO_FEATURES });

const server = app.listen(config.PORT, () => {
  console.log(`Nordflix API listening on :${config.PORT} (issuer ${config.keycloakIssuer}, demo features ${config.DEMO_FEATURES ? 'on' : 'off'})`);
});

/** Stops accepting requests, then closes every database connection. */
async function shutdown(signal: string): Promise<void> {
  console.log(`${signal} received, shutting down`);
  server.close();
  await Promise.allSettled([closePostgres(), closeMongo(), closeCassandra()]);
  process.exit(0);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
