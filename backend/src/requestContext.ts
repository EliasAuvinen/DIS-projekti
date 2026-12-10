/**
 * Per-request context, stored in AsyncLocalStorage so database modules can record which node
 * served the request without passing `res` around. The names end up in the `X-Served-By`
 * response header (a demo feature: it shows partitioning and failover in the video).
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import type { NextFunction, Request, Response } from 'express';

interface RequestContext {
  servedBy: Set<string>;
}

const storage = new AsyncLocalStorage<RequestContext>();

/**
 * Records that a database node took part in the current request.
 * Does nothing outside a request (e.g. in the seed script).
 * @param node - container name, e.g. "pg-fi-primary" or "cassandra-2"
 */
export function recordServedBy(node: string): void {
  storage.getStore()?.servedBy.add(node);
}

/** @returns the nodes recorded so far for the current request (empty outside a request) */
export function servedByNodes(): string[] {
  return [...(storage.getStore()?.servedBy ?? [])];
}

/**
 * Express middleware: opens a request context and, if `exposeHeader` is true, writes the
 * recorded nodes to the `X-Served-By` header just before the response is sent.
 * @param exposeHeader - normally the DEMO_FEATURES flag
 */
export function requestContextMiddleware(exposeHeader: boolean) {
  return (_req: Request, res: Response, next: NextFunction): void => {
    const context: RequestContext = { servedBy: new Set() };
    if (exposeHeader) {
      const originalWriteHead = res.writeHead;
      res.writeHead = function writeHeadWithServedBy(this: Response, ...args: unknown[]) {
        if (context.servedBy.size > 0 && !this.headersSent) {
          this.setHeader('X-Served-By', [...context.servedBy].join(', '));
        }
        return (originalWriteHead as (...a: unknown[]) => Response).apply(this, args);
      } as typeof res.writeHead;
    }
    storage.run(context, next);
  };
}
