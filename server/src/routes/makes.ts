/** Reference data for building filter UIs: makes, and the models of a make. */

import type { FastifyInstance } from 'fastify';
import { config } from '../config.ts';
import { makesQuerySchema } from '../schemas.ts';
import { makesResponse } from '../responses.ts';
import * as repo from '../repo/listings.repo.ts';

export default async function makes(app: FastifyInstance): Promise<void> {
  app.get<{ Querystring: { make?: string } }>(
    '/v1/makes',
    { schema: { querystring: makesQuerySchema, response: makesResponse } },
    async (req, reply) => {
      reply.header('Cache-Control', config.cacheControl);
      if (req.query.make) {
        return { make: req.query.make, models: await repo.modelsOf(req.query.make) };
      }
      return { makes: await repo.makes() };
    },
  );
}
