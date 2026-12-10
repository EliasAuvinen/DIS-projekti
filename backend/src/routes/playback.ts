/**
 * Playback API — scenario "Title page and playback" (Fig 4).
 * Databases: PostgreSQL (subscription, profile check), MongoDB (title, licence), Cassandra
 * (progress + history, consistency ONE), MinIO (presigned video URL, failover to minio-b).
 *
 *   POST /api/playback/:titleId/start   entitlement check -> presigned URL + resume position
 *   PUT  /api/playback/progress         player position every 10 s / on pause / on close
 *   GET  /api/history?month=YYYY-MM     one Cassandra partition (profile, month)
 */
import { Router } from 'express';
import { z } from 'zod';
import { requireRole } from '../auth/middleware.js';
import { monthKey } from '../services/months.js';
import { historyForMonth, saveProgress, startPlayback } from '../services/playback.js';
import { requireProfile } from '../services/profileContext.js';
import { titleIdSchema } from './catalogue.js';
import { countryOf } from './country.js';

export const playbackRouter = Router();
playbackRouter.use(['/playback', '/history'], requireRole('account_owner', 'profile_user'));

/** Episode ids look like "t-000001-s1e3"; movies use ''. */
const episodeIdSchema = z.string().regex(/^(t-\d{6}-s\d{1,2}e\d{1,3})?$/, 'Invalid episode id');

const startBody = z.object({
  episodeId: episodeIdSchema.optional(),
  fromStart: z.boolean().optional(),
}).strict();

/** Longest file we store is 95 min; 6 h leaves room without accepting nonsense. */
const MAX_DURATION_SEC = 6 * 3600;

const progressBody = z.object({
  titleId: titleIdSchema,
  episodeId: episodeIdSchema,
  positionSec: z.number().min(0).max(MAX_DURATION_SEC),
  durationSec: z.number().int().min(1).max(MAX_DURATION_SEC),
  device: z.string().trim().min(1).max(20).regex(/^[a-z0-9-]+$/).optional(),
}).strict().refine((body) => !body.episodeId || body.episodeId.startsWith(`${body.titleId}-`), {
  message: 'episodeId does not belong to titleId', path: ['episodeId'],
});

playbackRouter.post('/playback/:titleId/start', async (req, res) => {
  const titleId = titleIdSchema.parse(req.params.titleId);
  const body = startBody.parse(req.body ?? {});
  const context = await requireProfile(req);
  res.json(await startPlayback(context, titleId, body, countryOf(req)));
});

playbackRouter.put('/playback/progress', async (req, res) => {
  const body = progressBody.parse(req.body);
  const context = await requireProfile(req);
  res.json(await saveProgress(context, body, countryOf(req)));
});

const historyQuery = z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional() });

playbackRouter.get('/history', async (req, res) => {
  const { month } = historyQuery.parse(req.query);
  const { profile } = await requireProfile(req);
  res.json(await historyForMonth(profile.id, month ?? monthKey(new Date())));
});
