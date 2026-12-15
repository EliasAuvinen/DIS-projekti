/**
 * GET /api/health — liveness probe for Docker and the proxy. No authentication, touches no database.
 * See GET /api/cluster for individual database nodes.
 */
import { Router } from 'express';

export const healthRouter = Router();

healthRouter.get('/health', (_req, res) => {
  res.json({ status: 'ok', time: new Date().toISOString() });
});
