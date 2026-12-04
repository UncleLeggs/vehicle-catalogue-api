/** Builds the Fastify app: security plugins, uniform error shape, routes.
 *  Exported separately from server.ts so tests can build an instance without
 *  binding a port. */

import Fastify, { type FastifyInstance, type FastifyError } from 'fastify';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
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
  app.addHook('onSend', async (req, reply, payload) => {
    reply.header('Permissions-Policy', PERMISSIONS_POLICY);
    // Belt-and-braces: Fastify never sets X-Powered-By, but assert it's gone.
    reply.removeHeader('x-powered-by');
    // Swagger UI needs its own scripts/styles, which the API's default-src
    // 'none' policy forbids. Relax CSP for the /docs subtree only, so the API
    // itself stays locked down. The spec at /openapi.json is unaffected.
    if (req.url.startsWith('/docs')) {
      reply.header(
        'Content-Security-Policy',
        "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; img-src 'self' data:",
      );
    }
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

  // Land the bare URL on the interactive docs, so a showcase link is useful.
  app.get('/', async (_req, reply) => reply.redirect('/docs'));

  return app;
}
