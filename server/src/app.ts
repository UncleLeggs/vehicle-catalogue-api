/** Builds the Fastify app: security plugins, uniform error shape, routes.
 *  Exported separately from server.ts so tests can build an instance without
 *  binding a port. */

import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import Fastify, { type FastifyInstance, type FastifyError, type FastifyPluginCallback } from 'fastify';
import helmet from '@fastify/helmet';
import cors from '@fastify/cors';
import etag from '@fastify/etag';
import fastifyStatic from '@fastify/static';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import { config } from './config.ts';
import { helmetOptions, PERMISSIONS_POLICY, UI_CSP, DOCS_CSP } from './security.ts';
import health from './routes/health.ts';
import search from './routes/search.ts';
import listing from './routes/listing.ts';
import makes from './routes/makes.ts';

// fastify-metrics is CJS: its runtime default export is the module namespace
// whose `.default` is the plugin, which the ESM default-import types get wrong.
// Resolve it explicitly via require so the type matches what actually loads.
const require = createRequire(import.meta.url);
const metricsExport = require('fastify-metrics');
const metrics = (metricsExport.default ?? metricsExport) as FastifyPluginCallback<{ endpoint?: string }>;

// The built web client (web/dist), served at /. Optional: absent in backend-only
// dev/CI, where / falls back to a hint. Overridable with WEB_DIR.
const WEB_DIR = process.env.WEB_DIR
  ? join(process.cwd(), process.env.WEB_DIR)
  : join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'web', 'dist');

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({
    logger: { level: config.logLevel },
    // Trust the proxy so rate limiting keys off the real client IP behind a CDN.
    trustProxy: true,
    // Correlate logs across a request; honour an inbound X-Request-Id if present.
    requestIdHeader: 'x-request-id',
    // Don't echo big bodies or absurd URLs back; keep attack surface tight.
    bodyLimit: 64 * 1024,
    ajv: { customOptions: { coerceTypes: true, removeAdditional: false, allErrors: false } },
  });

  // SECURITY.md F-4/F-5 + positive controls: strong headers on every response.
  await app.register(helmet, helmetOptions);
  app.addHook('onSend', async (req, reply, payload) => {
    reply.header('Permissions-Policy', PERMISSIONS_POLICY);
    reply.header('x-request-id', String(req.id)); // echo the correlation id
    // Belt-and-braces: Fastify never sets X-Powered-By, but assert it's gone.
    reply.removeHeader('x-powered-by');
    // The API is default-src 'none'; the browser-facing surfaces (Swagger UI and
    // the demo app at /) need their own scripts/styles, so relax CSP for just
    // those paths. The JSON API stays fully locked down.
    if (req.url.startsWith('/docs')) {
      reply.header('Content-Security-Policy', DOCS_CSP);
    } else if (req.url === '/') {
      reply.header('Content-Security-Policy', UI_CSP);
    }
    return payload;
  });

  // Public, read-only catalogue: permissive CORS so any browser or tool can call it.
  await app.register(cors, { origin: '*', methods: ['GET', 'POST', 'OPTIONS'] });

  // Conditional requests: ETag + 304 on the cacheable reads.
  await app.register(etag);

  // Prometheus metrics at /metrics (default process metrics + per-route timings).
  await app.register(metrics, { endpoint: '/metrics' });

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

  // OpenAPI: the spec is generated from the route schemas already declared for
  // validation, so docs cannot drift from what the API actually accepts.
  await app.register(swagger, {
    openapi: {
      info: {
        title: 'Luxauto API',
        version: '0.1.0',
        description: 'Reference marketplace backend. Public, read-only catalogue.',
      },
    },
  });
  await app.register(swaggerUi, { routePrefix: '/docs' });

  await app.register(health);
  await app.register(search);
  await app.register(listing);
  await app.register(makes);

  // Machine-readable spec for Postman/Insomnia/codegen.
  app.get('/openapi.json', async () => app.swagger());

  // Serve the built React client at / (the showcase landing page). Registered
  // after the API routes, so its wildcard never shadows them. When the client
  // hasn't been built (backend-only dev/CI), / returns a short hint instead.
  if (existsSync(join(WEB_DIR, 'index.html'))) {
    await app.register(fastifyStatic, { root: WEB_DIR, index: ['index.html'] });
  } else {
    app.get('/', async (_req, reply) =>
      reply.type('text/html').send(
        '<!doctype html><meta charset=utf-8><title>Luxauto API</title>' +
        '<p>API is running. The web client is not built here — see <a href="/docs">/docs</a> for the interactive API.</p>',
      ));
  }

  return app;
}
