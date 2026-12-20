/**
 * Express middleware for authentication (valid Keycloak token) and authorisation (role checks).
 * Users never reach a database without passing through here (Part 1, section 4.2).
 */
import type { NextFunction, Request, Response } from 'express';
import { HttpError } from '../errors.js';
import { catalogueCountry, type Country } from '../regions.js';
import { TokenError, type AuthUser, type Role } from './keycloak.js';

declare global {
  namespace Express {
    interface Request {
      /** Set by requireAuth. */
      user?: AuthUser;
      /** Country whose catalogue this request sees (home country, or demo switcher). Set by requireAuth. */
      country?: Country;
    }
  }
}

type VerifyToken = (token: string) => Promise<AuthUser>;

/**
 * Builds the middleware that requires a valid `Authorization: Bearer <token>` header.
 * On success sets `req.user` and `req.country`; otherwise answers 401.
 * @param verifyToken - function from createTokenVerifier
 * @param demoFeaturesEnabled - whether the `X-Demo-Country` header may override the country
 */
export function createRequireAuth(verifyToken: VerifyToken, demoFeaturesEnabled: boolean) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const header = req.headers.authorization ?? '';
    const [scheme, token] = header.split(' ');
    if (scheme?.toLowerCase() !== 'bearer' || !token) {
      throw new HttpError(401, 'UNAUTHENTICATED', 'Missing bearer token');
    }
    try {
      req.user = await verifyToken(token);
    } catch (error) {
      if (error instanceof TokenError) throw new HttpError(401, 'UNAUTHENTICATED', error.message);
      throw error;
    }
    req.country = catalogueCountry(req.user.country, req.header('x-demo-country'), demoFeaturesEnabled);
    next();
  };
}

/**
 * Middleware factory: lets the request through only if the user has at least one of `roles`.
 * Must run after requireAuth.
 * @param roles - accepted roles
 */
export function requireRole(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) throw new HttpError(401, 'UNAUTHENTICATED', 'Not signed in');
    if (!roles.some((role) => req.user!.roles.includes(role))) {
      throw new HttpError(403, 'FORBIDDEN', `Requires one of the roles: ${roles.join(', ')}`);
    }
    next();
  };
}

/**
 * Returns the signed-in user of a request that passed requireAuth.
 * @throws HttpError 401 if called on an unauthenticated request
 */
export function currentUser(req: Request): AuthUser {
  if (!req.user) throw new HttpError(401, 'UNAUTHENTICATED', 'Not signed in');
  return req.user;
}
