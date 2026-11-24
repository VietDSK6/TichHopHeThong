import type { Server } from 'node:http';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { errorMessage } from './logger.ts';

/** An expected failure with the status and code the API contract defines (docs/07). */
export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** Validate input at the HTTP boundary; failures become a 400 with the standard shape. */
export function validate<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => ({
      path: i.path.join('.'),
      message: i.message,
    }));
    throw new HttpError(400, 'INVALID_INPUT', 'Request validation failed', details);
  }
  return parsed.data;
}

export function createApp(routes: (app: Express) => void, bodyLimit = '256kb'): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: bodyLimit }));
  routes(app);
  app.use((req: Request) => {
    throw new HttpError(404, 'NOT_FOUND', `No route for ${req.method} ${req.path}`);
  });
  // Express recognises an error handler by its four parameters.
  app.use((error: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(error);
      return;
    }
    if (error instanceof HttpError) {
      const { status, code, message, details } = error;
      res.status(status).json({ error: { code, message, ...(details ? { details } : {}) } });
      return;
    }
    // body-parser errors carry a 4xx status for malformed or oversized JSON.
    const status =
      error instanceof Error && 'status' in error && typeof error.status === 'number'
        ? error.status
        : 500;
    const code = status < 500 ? 'INVALID_INPUT' : 'INTERNAL_ERROR';
    res.status(status).json({ error: { code, message: errorMessage(error) } });
  });
  return app;
}

export function listen(app: Express, port: number): Promise<Server> {
  return new Promise((resolve, reject) => {
    const server = app.listen(port, (error?: Error) => (error ? reject(error) : resolve(server)));
  });
}

export function closeServer(server: Server): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  });
}
