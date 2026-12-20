/**
 * Verifies Keycloak access tokens (OAuth 2.0 / OpenID Connect, Part 1 section 5.3).
 *
 * The signature is checked against Keycloak's public keys (JWKS, cached by `jose`), and the token
 * must have the expected issuer (public Keycloak URL) and audience ("nordflix-api").
 */
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';
import { isCountry, regionForCountry, type Country, type Region } from '../regions.js';

export const ROLES = ['account_owner', 'profile_user', 'content_manager', 'support_agent'] as const;
export type Role = (typeof ROLES)[number];

/** The signed-in user, as the rest of the backend sees it. */
export interface AuthUser {
  keycloakId: string;
  email: string;
  fullName: string;
  roles: Role[];
  /** Home country from the registration form (FI or SE). */
  country: Country;
  /** Shard region derived from the home country. */
  region: Region;
}

interface KeycloakClaims extends JWTPayload {
  email?: string;
  name?: string;
  given_name?: string;
  family_name?: string;
  country?: string;
  realm_access?: { roles?: string[] };
}

export interface TokenVerifierOptions {
  jwksUrl: string;
  issuer: string;
  audience: string;
}

export class TokenError extends Error {}

/**
 * Creates a function that verifies a bearer token and turns its claims into an AuthUser.
 * @param options - JWKS URL, expected issuer and audience
 * @returns `verify(token)`, which resolves to the AuthUser or rejects with TokenError
 */
export function createTokenVerifier(options: TokenVerifierOptions) {
  const keySet = createRemoteJWKSet(new URL(options.jwksUrl));

  return async function verify(token: string): Promise<AuthUser> {
    let payload: KeycloakClaims;
    try {
      ({ payload } = await jwtVerify<KeycloakClaims>(token, keySet, {
        issuer: options.issuer,
        audience: options.audience,
      }));
    } catch (error) {
      throw new TokenError(`Invalid token: ${(error as Error).message}`);
    }
    return claimsToUser(payload);
  };
}

/**
 * Maps verified token claims to an AuthUser.
 * @param claims - payload of a verified Keycloak access token
 * @returns the user
 * @throws TokenError if a required claim is missing or invalid
 */
export function claimsToUser(claims: KeycloakClaims): AuthUser {
  if (!claims.sub) throw new TokenError('Token has no subject');
  if (!claims.email) throw new TokenError('Token has no email');

  const country = claims.country?.toUpperCase();
  const isStaff = (claims.realm_access?.roles ?? []).some((role) => role === 'content_manager' || role === 'support_agent');
  // Staff accounts may have any country; customers need a home region for their shard.
  const region = regionForCountry(country) ?? (isStaff ? 'fi' : null);
  if (!isCountry(country) || !region) {
    throw new TokenError('Token has no valid home country (expected FI or SE)');
  }

  const roles = (claims.realm_access?.roles ?? []).filter((role): role is Role =>
    (ROLES as readonly string[]).includes(role),
  );
  const fullName = claims.name || [claims.given_name, claims.family_name].filter(Boolean).join(' ') || claims.email;

  return { keycloakId: claims.sub, email: claims.email, fullName, roles, country, region };
}
