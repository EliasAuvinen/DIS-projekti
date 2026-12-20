/**
 * Error type for expected failures (bad input, missing rights, conflicts) and the Express
 * error handler that turns every error into a JSON response `{ error: { code, message } }`.
 */
import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';

export class HttpError extends Error {
  /**
   * @param status - HTTP status code to answer with
   * @param code - stable machine-readable code, e.g. "PROFILE_LIMIT"
   * @param message - human-readable explanation shown in the UI
   */
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

/** Express middleware for unknown routes: answers 404. */
export function notFoundHandler(req: Request, _res: Response, next: NextFunction): void {
  next(new HttpError(404, 'NOT_FOUND', `No route for ${req.method} ${req.path}`));
}

/**
 * Express error handler (must keep 4 parameters).
 * HttpError -> its status; zod validation error -> 400; anything else -> 500 (details only in the log).
 */
export function errorHandler(error: unknown, req: Request, res: Response, _next: NextFunction): void {
  if (error instanceof HttpError) {
    res.status(error.status).json({ error: { code: error.code, message: error.message } });
    return;
  }
  if (error instanceof ZodError) {
    res.status(400).json({
      error: { code: 'VALIDATION_FAILED', message: 'Invalid request', details: error.issues },
    });
    return;
  }
  console.error(`[error] ${req.method} ${req.originalUrl}`, error);
  res.status(500).json({ error: { code: 'INTERNAL', message: 'Something went wrong' } });
}
