/** Shared helper for routes that depend on the viewer's country. */
import type { Request } from 'express';
import { currentUser } from '../auth/middleware.js';
import type { Country } from '../regions.js';

/**
 * @param req - request that passed requireAuth
 * @returns the country used for licensing: demo switcher (if enabled) or the token's home country
 */
export function countryOf(req: Request): Country {
  return req.country ?? currentUser(req).country;
}
