/** JSON Schemas for request validation.
 *
 * SECURITY.md F-2: the public API should reject malformed input cleanly rather
 * than pass it downstream. Fastify validates every request against these before
 * a handler runs, answering a bad request with 400 {"error":"Invalid query
 * parameters"} (see app.ts) -- the same shape prod already returns. Combined
 * with parameterised SQL, untrusted input never reaches the query grammar.
 *
 * additionalProperties:false rejects unknown params, so typos and probing are
 * surfaced instead of silently ignored.
 */

const TEXT = { type: 'string', maxLength: 64, pattern: '^[\\p{L}\\p{N} .,_/+-]*$' } as const;

export const searchQuerySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    q:           { type: 'string', maxLength: 80 },
    make:        TEXT,
    model:       TEXT,
    fuel:        TEXT,
    gearbox:     TEXT,
    vehicleType: TEXT,
    transaction: { type: 'string', enum: ['sale', 'leasing', 'rent'] },
    priceMin:    { type: 'integer', minimum: 0, maximum: 100_000_000 },
    priceMax:    { type: 'integer', minimum: 0, maximum: 100_000_000 },
    yearMin:     { type: 'integer', minimum: 1900, maximum: 2100 },
    yearMax:     { type: 'integer', minimum: 1900, maximum: 2100 },
    mileageMax:  { type: 'integer', minimum: 0, maximum: 10_000_000 },
    powerMin:    { type: 'integer', minimum: 0, maximum: 10_000 },
    // Comma-separated option slugs; each must look like a slug.
    options:     { type: 'string', maxLength: 300, pattern: '^[a-z0-9_]+(,[a-z0-9_]+)*$' },
    sort:        { type: 'string', enum: ['recent', 'price_asc', 'price_desc', 'mileage_asc', 'year_desc'], default: 'recent' },
    limit:       { type: 'integer', minimum: 1, maximum: 100, default: 24 },
    // Keyset cursor (opaque, base64url) -- used by sort=recent.
    cursor:      { type: 'string', maxLength: 128, pattern: '^[A-Za-z0-9_-]+$' },
    // Offset page (1-based) -- used by the secondary sorts, bounded in the repo.
    page:        { type: 'integer', minimum: 1, maximum: 500, default: 1 },
  },
} as const;

export const idParamsSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['id'],
  properties: { id: { type: 'integer', minimum: 1 } },
} as const;

export const makesQuerySchema = {
  type: 'object',
  additionalProperties: false,
  properties: { make: TEXT },
} as const;

export const relayMessageBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['message'],
  properties: {
    message: { type: 'string', minLength: 1, maxLength: 2000 },
    // The buyer's own contact, shared only if they choose to. Free text because
    // it may be an email, a phone, or a name; bounded in length.
    replyTo: { type: 'string', maxLength: 200 },
  },
} as const;

export interface RelayMessageBody {
  message: string;
  replyTo?: string;
}

export interface SearchQuery {
  q?: string; make?: string; model?: string; fuel?: string; gearbox?: string;
  vehicleType?: string; transaction?: 'sale' | 'leasing' | 'rent';
  priceMin?: number; priceMax?: number; yearMin?: number; yearMax?: number;
  mileageMax?: number; powerMin?: number; options?: string;
  sort: 'recent' | 'price_asc' | 'price_desc' | 'mileage_asc' | 'year_desc';
  limit: number; cursor?: string; page: number;
}
