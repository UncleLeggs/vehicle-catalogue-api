/** Search, facets and count over the catalogue. All reads are public and
 *  cacheable (mirrors the CDN fronting noted as a positive control). */

import type { FastifyInstance } from 'fastify';
import { config } from '../config.ts';
import { searchQuerySchema, type SearchQuery } from '../schemas.ts';
import { searchResponse, facetsResponse, countResponse } from '../responses.ts';
import { toListItem } from '../mappers.ts';
import * as repo from '../repo/listings.repo.ts';

// Tiny in-process TTL cache for facet/count responses. Facets are expensive
// (aggregations) and tolerate mild staleness, so a short TTL cuts repeated
// scans without adding a cache tier. Keyed by the filter signature.
const TTL_MS = 60_000;
const cache = new Map<string, { at: number; value: unknown }>();
function memo<T>(key: string, produce: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return Promise.resolve(hit.value as T);
  return produce().then((value) => { cache.set(key, { at: Date.now(), value }); return value; });
}
// Only the fields that change the result set belong in the cache key.
function sig(q: SearchQuery): string {
  const { limit, cursor, page, sort, ...filters } = q;
  return JSON.stringify(filters, Object.keys(filters).sort());
}

export default async function search(app: FastifyInstance): Promise<void> {
  app.get<{ Querystring: SearchQuery }>(
    '/v1/listings',
    { schema: { querystring: searchQuerySchema, response: searchResponse } },
    async (req, reply) => {
      const q = req.query;
      const result = await repo.search(q);
      reply.header('Cache-Control', config.cacheControl);
      return {
        items: result.items.map(toListItem),
        paging: result.sort === 'recent'
          ? { mode: 'keyset', limit: q.limit, nextCursor: result.nextCursor }
          : { mode: 'offset', limit: q.limit, page: result.page },
        sort: result.sort,
      };
    },
  );

  app.get<{ Querystring: SearchQuery }>(
    '/v1/listings/facets',
    { schema: { querystring: searchQuerySchema, response: facetsResponse } },
    async (req, reply) => {
      reply.header('Cache-Control', config.cacheControl);
      return memo(`facets:${sig(req.query)}`, () => repo.facets(req.query));
    },
  );

  app.get<{ Querystring: SearchQuery }>(
    '/v1/listings/count',
    { schema: { querystring: searchQuerySchema, response: countResponse } },
    async (req, reply) => {
      reply.header('Cache-Control', config.cacheControl);
      const total = await memo(`count:${sig(req.query)}`, () => repo.count(req.query));
      return { total };
    },
  );
}
