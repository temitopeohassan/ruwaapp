import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance } from 'fastify';
import { ZodError } from 'zod';
import type { Config } from './config.ts';
import { createPool, type Db } from './db/pool.ts';
import { AppError } from './lib/errors.ts';
import { sandboxProviders } from './providers/sandbox.ts';
import type { Providers } from './providers/types.ts';
import { consoleRoutes } from './routes/console.ts';
import { customerRoutes } from './routes/customer.ts';
import { webhookRoutes } from './routes/webhooks.ts';
import type { Ctx } from './services/context.ts';

declare module 'fastify' {
  interface FastifyInstance {
    ctx: Ctx;
  }
}

export interface BuildOptions {
  config: Config;
  db?: Db;
  providers?: Providers;
  logger?: boolean;
}

export async function buildApp(opts: BuildOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger: opts.logger === false ? false : { level: opts.config.NODE_ENV === 'production' ? 'info' : 'debug', redact: ['req.headers.authorization', 'body.pin'] },
    trustProxy: true,
  });
  const db = opts.db ?? createPool(opts.config.DATABASE_URL);
  const providers = opts.providers ?? sandboxProviders((msg) => app.log.info(msg));
  if (!opts.config.SANDBOX && !opts.providers) throw new Error('Live mode needs real providers');

  app.decorate('ctx', { db, config: opts.config, providers, log: app.log });

  await app.register(cors, {
    origin: opts.config.CORS_ORIGINS === '*' ? true : opts.config.CORS_ORIGINS.split(','),
    allowedHeaders: ['content-type', 'authorization', 'idempotency-key'],
  });
  await app.register(jwt, { secret: opts.config.JWT_SECRET });
  await app.register(rateLimit, { max: 300, timeWindow: '1 minute' });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof AppError) {
      return reply.status(err.status).send({ error: { code: err.code, message: err.message, details: err.details } });
    }
    if (err instanceof ZodError) {
      const first = err.issues[0];
      return reply.status(400).send({
        error: { code: 'VALIDATION', message: first ? `${first.path.join('.') || 'body'}: ${first.message}` : 'Invalid request', details: err.issues },
      });
    }
    const e = err as { statusCode?: number; message?: string };
    if (e.statusCode && e.statusCode < 500) {
      return reply.status(e.statusCode).send({ error: { code: 'REQUEST_ERROR', message: e.message } });
    }
    req.log.error({ err }, 'unhandled error');
    return reply.status(500).send({ error: { code: 'INTERNAL', message: 'Something went wrong on our side. Try again shortly.' } });
  });

  app.get('/health', async () => {
    await db.query('select 1');
    return { ok: true, sandbox: opts.config.SANDBOX };
  });

  await app.register(customerRoutes, { prefix: '/v1' });
  await app.register(consoleRoutes, { prefix: '/console' });
  await app.register(webhookRoutes, { prefix: '/webhooks' });

  app.addHook('onClose', async () => {
    if (!opts.db) await db.end();
  });
  return app;
}
