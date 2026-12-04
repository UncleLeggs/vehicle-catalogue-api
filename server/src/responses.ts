/** Response JSON Schemas, attached to routes so the OpenAPI spec documents what
 *  each endpoint returns (not just what it accepts).
 *
 *  Safety note: every object here sets `additionalProperties: true`. Fastify
 *  compiles a fast serializer from a response schema and, by default, STRIPS any
 *  property the schema doesn't list. That is exactly the kind of silent payload
 *  change we don't want -- a field added to a mapper would vanish from the wire
 *  until someone updated the schema, and a privacy field could be dropped or
 *  kept by accident. With additionalProperties:true the serializer passes every
 *  field through unchanged, so these schemas document the shape without ever
 *  altering the bytes. The source of truth for the shape remains the shared
 *  TypeScript contract that the mappers are checked against.
 */

const errorSchema = {
  type: 'object',
  additionalProperties: true,
  properties: { error: { type: 'string' } },
} as const;

const listItemSchema = {
  type: 'object',
  additionalProperties: true,
  properties: {
    id: { type: 'integer' },
    url: { type: 'string' },
    make: { type: ['string', 'null'] },
    model: { type: ['string', 'null'] },
    title: { type: ['string', 'null'] },
    year: { type: ['integer', 'null'] },
    mileageKm: { type: ['integer', 'null'] },
    priceEur: { type: ['integer', 'null'] },
    strikethroughPriceEur: { type: ['integer', 'null'] },
    fuel: { type: ['string', 'null'] },
    gearbox: { type: ['string', 'null'] },
    powerHp: { type: ['integer', 'null'] },
    vehicleType: { type: 'string' },
    transaction: { type: 'string' },
    city: { type: ['string', 'null'] },
    country: { type: ['string', 'null'] },
    sellerType: { type: 'string', enum: ['professional', 'private'] },
    listingFormat: { type: ['string', 'null'] },
    thumbnail: { type: ['string', 'null'] },
    imageCount: { type: 'integer' },
    publishedAt: { type: ['string', 'null'] },
  },
} as const;

const pagingSchema = {
  type: 'object',
  additionalProperties: true,
  properties: {
    mode: { type: 'string', enum: ['keyset', 'offset'] },
    limit: { type: 'integer' },
    nextCursor: { type: ['string', 'null'] },
    page: { type: 'integer' },
  },
} as const;

export const searchResponse = {
  200: {
    type: 'object',
    additionalProperties: true,
    properties: {
      items: { type: 'array', items: listItemSchema },
      paging: pagingSchema,
      sort: { type: 'string' },
    },
  },
} as const;

const facetCount = {
  type: 'object',
  additionalProperties: true,
  properties: { value: { type: 'string' }, count: { type: 'integer' } },
} as const;

export const facetsResponse = {
  200: {
    type: 'object',
    additionalProperties: true,
    properties: {
      total: { type: 'integer' },
      priceOnRequest: { type: 'integer' },
      byMake: { type: 'array', items: facetCount },
      byFuel: { type: 'array', items: facetCount },
      byTransaction: { type: 'array', items: facetCount },
    },
  },
} as const;

export const countResponse = {
  200: {
    type: 'object',
    additionalProperties: true,
    properties: { total: { type: 'integer' } },
  },
} as const;

export const detailResponse = {
  200: {
    type: 'object',
    additionalProperties: true,
    properties: {
      ...listItemSchema.properties,
      specification: { type: ['string', 'null'] },
      category: { type: ['string', 'null'] },
      manufacturingDate: { type: ['string', 'null'] },
      cubicCapacity: { type: ['integer', 'null'] },
      externalColor: { type: ['string', 'null'] },
      numberOfPlaces: { type: ['integer', 'null'] },
      vatRecoverable: { type: ['boolean', 'null'] },
      options: { type: 'array', items: { type: 'string' } },
      description: { type: ['string', 'null'] },
      images: { type: 'array', items: { type: 'string' } },
      zipCode: { type: ['string', 'null'] },
      sellerName: { type: ['string', 'null'] },
      scrapedAt: { type: ['string', 'null'] },
    },
  },
  404: errorSchema,
} as const;

export const contactResponse = {
  200: {
    type: 'object',
    additionalProperties: true,
    properties: {
      sellerType: { type: 'string', enum: ['professional', 'private'] },
      name: { type: ['string', 'null'] },
      options: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: true,
          properties: {
            channel: { type: 'string', enum: ['direct', 'relay', 'phone_proxy'] },
            available: { type: 'boolean' },
            reason: { type: 'string' },
            modeled: { type: 'boolean' },
            phone: { type: ['string', 'null'] },
            website: { type: ['string', 'null'] },
            endpoint: { type: 'string' },
          },
        },
      },
    },
  },
  404: errorSchema,
} as const;

export const relayResponse = {
  202: {
    type: 'object',
    additionalProperties: true,
    properties: {
      status: { type: 'string', enum: ['queued'] },
      reference: { type: 'integer' },
    },
  },
  404: errorSchema,
} as const;

export const makesResponse = {
  200: {
    type: 'object',
    additionalProperties: true,
    properties: {
      makes: { type: 'array', items: facetCount },
      make: { type: 'string' },
      models: { type: 'array', items: facetCount },
    },
  },
} as const;
