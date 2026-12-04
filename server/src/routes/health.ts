/** Liveness and readiness. Kept dependency-light so orchestrators can poll them
 *  cheaply; /ready is the one that actually touches the database. */

import type { FastifyInstance } from 'fastify';
import { query } from '../db.ts';

export default async function health(app: FastifyInstance): Promise<void> {
  // Liveness: the process is up. No I/O.
  app.get('/health', async () => ({ status: 'ok' }));

  // Readiness: can we serve traffic? Verify a DB round-trip.
  app.get('/ready', async (_req, reply) => {
    try {
      await query('SELECT 1');
      return { status: 'ready' };
    } catch {
      return reply.code(503).send({ status: 'unavailable' });
    }
  });
}
