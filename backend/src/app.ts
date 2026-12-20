import express, { type NextFunction, type Request, type Response } from 'express';
import type { AuthUser } from './auth/keycloak.js';
import { createRequireAuth } from './auth/middleware.js';
import { errorHandler, notFoundHandler } from './errors.js';
import { clusterStatus } from './services/cluster.js';
import { requestContextMiddleware } from './requestContext.js';
import { healthRouter } from './routes/health.js';
import { meRouter } from './routes/me.js';
import { catalogueRouter } from './routes/catalogue.js';
import { playbackRouter } from './routes/playback.js';
import { profilesRouter } from './routes/profiles.js';
import { subscriptionRouter } from './routes/subscription.js';
import { watchlistRouter } from './routes/watchlist.js';

export interface AppOptions {
  /** Verifies a bearer token (createTokenVerifier in production, a stub in tests). */
  verifyToken: (token: string) => Promise<AuthUser>;
  /** Enables the country switcher, cluster page and served-by header. */
  demoFeatures: boolean;
}

/** Logs one line per request: method, path, status, duration. */
function requestLogger(req: Request, res: Response, next: NextFunction): void {
  const started = performance.now();
  res.on('finish', () => {
    const ms = (performance.now() - started).toFixed(0);
    console.log(`${req.method} ${req.originalUrl} ${res.statusCode} ${ms}ms`);
  });
  next();
}

/**
 * Creates the Express app.
 * @param options - token verifier and feature flags
 * @returns a ready-to-listen Express application
 */
export function createApp(options: AppOptions): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.locals.demoFeatures = options.demoFeatures;
  if (options.demoFeatures) app.use(requestContextMiddleware);
  app.use(requestLogger);
  app.use(express.json({ limit: '100kb' }));

  // Public
  app.use('/api', healthRouter);

  // Everything below needs a valid Keycloak token.
  const requireAuth = createRequireAuth(options.verifyToken, options.demoFeatures);
  app.use('/api', requireAuth, meRouter, profilesRouter, catalogueRouter, playbackRouter, watchlistRouter, subscriptionRouter);

  if (options.demoFeatures) {
    app.get('/api/cluster', async (_req, res) => {
      res.set('Cache-Control', 'no-store').json(await clusterStatus());
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
