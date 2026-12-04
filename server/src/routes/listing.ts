/** Single-listing detail, and the one guarded path to contact data. */

import type { FastifyInstance } from 'fastify';
import { config } from '../config.ts';
import { idParamsSchema } from '../schemas.ts';
import { toDetail, toContact } from '../mappers.ts';
import * as repo from '../repo/listings.repo.ts';

interface IdParams { id: number; }

export default async function listing(app: FastifyInstance): Promise<void> {
  // Detail: rich specs and media, but NO contact fields (SECURITY.md F-1/F-2).
  app.get<{ Params: IdParams }>(
    '/v1/listings/:id',
    { schema: { params: idParamsSchema } },
    async (req, reply) => {
      const row = await repo.byId(req.params.id);
      if (!row || row.status !== 'Active') return reply.code(404).send({ error: 'Listing not found' });
      reply.header('Cache-Control', config.cacheControl);
      return toDetail(row);
    },
  );

  // Contact reveal: the only endpoint that returns contact data, and the most
  // sensitive one, so it gets the tightest rate limit (SECURITY.md F-1/F-3).
  // Never cached. Private sellers get a masked proxy, never a raw number.
  app.get<{ Params: IdParams }>(
    '/v1/listings/:id/contact',
    {
      schema: { params: idParamsSchema },
      config: { rateLimit: { max: config.rateLimit.contact, timeWindow: '1 minute' } },
    },
    async (req, reply) => {
      const row = await repo.byId(req.params.id);
      if (!row || row.status !== 'Active') return reply.code(404).send({ error: 'Listing not found' });
      reply.header('Cache-Control', 'no-store');
      return toContact(row);
    },
  );
}
