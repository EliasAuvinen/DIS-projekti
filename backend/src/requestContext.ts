import { AsyncLocalStorage } from 'node:async_hooks';
import type { NextFunction, Request, Response } from 'express';

interface RequestContext {
  res: Response;
  servedBy: Set<string>;
}

const storage = new AsyncLocalStorage<RequestContext>();

/** Keep database calls tied to their own response, even during concurrent requests. */
export function requestContextMiddleware(_req: Request, res: Response, next: NextFunction): void {
  storage.run({ res, servedBy: new Set<string>() }, next);
}

/** Add a database node to the current response header once. */
export function recordServedBy(node: string): void {
  const context = storage.getStore();
  if (!context || context.res.headersSent || context.servedBy.has(node)) return;

  context.servedBy.add(node);
  context.res.set('X-Served-By', [...context.servedBy].join(', '));
}
