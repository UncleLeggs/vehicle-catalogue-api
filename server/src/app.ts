/** Builds the Fastify app: security plugins, uniform error shape, routes.
 *  Exported separately from server.ts so tests can build an instance without
 *  binding a port. */

import Fastify, { type FastifyInstance, type FastifyError } from 'fastify';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import { config } from './config.ts';
import { helmetOptions, PERMISSIONS_POLICY } from './security.ts';
import health from './routes/health.ts';
import search from './routes/search.ts';
import listing from './routes/listing.ts';
import makes from './routes/makes.ts';

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({
    logger: { level: config.logLevel },
    // Trust the proxy so rate limiting keys off the real client IP behind a CDN.
    trustProxy: true,
    // Don't echo big bodies or absurd URLs back; keep attack surface tight.
    bodyLimit: 64 * 1024,
    ajv: { customOptions: { coerceTypes: true, removeAdditional: false, allErrors: false } },
  });

  // SECURITY.md F-4/F-5 + positive controls: strong headers on every response.
  await app.register(helmet, helmetOptions);
  app.addHook('onSend', async (_req, reply, payload) => {
    reply.header('Permissions-Policy', PERMISSIONS_POLICY);
    // Belt-and-braces: Fastify never sets X-Powered-By, but assert it's gone.
    reply.removeHeader('x-powered-by');
    return payload;
  });

  // SECURITY.md F-3: per-IP rate limiting. Routes can tighten it (contact does).
  await app.register(rateLimit, {
    global: true,
    max: config.rateLimit.global,
    timeWindow: '1 minute',
  });

  // Uniform validation error (SECURITY.md F-2: mirror prod's clean 400 rather
  // than a stack trace or 500). Unexpected errors are logged but not exposed.
  app.setErrorHandler((err: FastifyError, req, reply) => {
    if (err.validation) {
      return reply.code(400).send({ error: 'Invalid query parameters' });
    }
    const status = err.statusCode ?? reply.statusCode;
    if (status === 429) {
      return reply.code(429).send({ error: 'Too many requests' });
    }
    if (typeof status === 'number' && status >= 400 && status < 500) {
      return reply.code(status).send({ error: err.message });
    }
    req.log.error({ err }, 'unhandled error');
    return reply.code(500).send({ error: 'Internal server error' });
  });

  app.setNotFoundHandler((_req, reply) => reply.code(404).send({ error: 'Not found' }));

  await app.register(health);
  await app.register(search);
  await app.register(listing);
  await app.register(makes);

  return app;
}
