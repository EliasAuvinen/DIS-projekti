/**
 * Profiles API — scenario "Profile selection and management" (Fig 2).
 * Databases: PostgreSQL (profiles on the account's regional shard); Cassandra on delete (viewing data).
 *
 *   GET    /api/profiles        list (any customer)
 *   POST   /api/profiles        create      (account owner) -> 201, 409 PROFILE_LIMIT / PROFILE_NAME_TAKEN
 *   PATCH  /api/profiles/:id    edit        (account owner) -> 200, 404, 409 PROFILE_NAME_TAKEN
 *   DELETE /api/profiles/:id    delete      (account owner) -> 200, 404, 409 LAST_PROFILE
 */
import { Router } from 'express';
import { z } from 'zod';
import { currentUser, requireRole } from '../auth/middleware.js';
import { findOrProvisionAccount } from '../services/accounts.js';
import {
  AVATARS, createProfile, deleteProfile, LANGUAGES, listProfiles, MAX_PROFILES, updateProfile,
} from '../services/profiles.js';
import { forgetProfile } from '../services/profileContext.js';
import type { DeleteProfileResponse, ProfilesResponse } from '../types/api.js';

export const profilesRouter = Router();

/** Letters (any alphabet), digits, spaces, hyphen and apostrophe; 1-40 characters after trimming. */
const profileName = z.string().trim().min(1).max(40).regex(/^[\p{L}\p{N}' -]+$/u, 'Use letters, numbers, spaces, - or \'');

const createSchema = z.object({
  name: profileName,
  avatar: z.enum(AVATARS).optional(),
  displayLanguage: z.enum(LANGUAGES).optional(),
  subtitleLanguage: z.enum(LANGUAGES).nullable().optional(),
  isKids: z.boolean().optional(),
});
const updateSchema = createSchema.partial().strict();
const idParam = z.object({ id: z.string().uuid() });

profilesRouter.get('/profiles', requireRole('account_owner', 'profile_user'), async (req, res) => {
  const user = currentUser(req);
  const { account } = await findOrProvisionAccount(user);
  const body: ProfilesResponse = { profiles: await listProfiles(user, account.id), maxProfiles: MAX_PROFILES };
  res.json(body);
});

profilesRouter.post('/profiles', requireRole('account_owner'), async (req, res) => {
  const user = currentUser(req);
  const input = createSchema.parse(req.body);
  const { account } = await findOrProvisionAccount(user);
  res.status(201).json(await createProfile(user, account.id, input));
});

profilesRouter.patch('/profiles/:id', requireRole('account_owner'), async (req, res) => {
  const user = currentUser(req);
  const { id } = idParam.parse(req.params);
  const changes = updateSchema.parse(req.body);
  const { account } = await findOrProvisionAccount(user);
  const updated = await updateProfile(user, account.id, id, changes);
  forgetProfile(id); // e.g. the kids flag changes what this profile may watch
  res.json(updated);
});

profilesRouter.delete('/profiles/:id', requireRole('account_owner'), async (req, res) => {
  const user = currentUser(req);
  const { id } = idParam.parse(req.params);
  const { account } = await findOrProvisionAccount(user);
  const result: DeleteProfileResponse = { deleted: true, ...(await deleteProfile(user, account.id, id)) };
  forgetProfile(id);
  res.json(result);
});
