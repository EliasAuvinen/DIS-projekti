/**
 * GET /api/health — liveness probe for Docker and the proxy. No authentication, touches no database.
 * (Per-node database health comes with GET /api/cluster in milestone M5.)
 */
import { Router } from 'express';

export const healthRouter = Router();

healthRouter.get('/health', (_req, res) => {
  res.json({ status: 'ok', time: new Date().toISOString() });
});
