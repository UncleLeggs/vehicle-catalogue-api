/** Database row -> API DTO. The projection IS the privacy boundary.
 *
 * SECURITY.md F-1 / F-2: contact details appear in NO list or detail payload.
 * They are reachable only through the dedicated, rate-limited reveal endpoint
 * (toContact below). The list projection is deliberately lean so a bulk crawl
 * of the catalogue yields no personal data and no more than the UI needs.
 */

export interface DbListing {
  id: number;
  url: string;
  vehicle_type: string;
  transaction_type: string;
  category: string | null;
  make: string | null;
  model: string | null;
  full_name: string | null;
  specification: string | null;
  manufacturing_year: number | null;
  manufacturing_date: Date | null;
  mileage_km: number | null;
  price_eur: number | null;
  strikethrough_price_eur: number | null;
  vat_recoverable: boolean | null;
  fuel: string | null;
  gearbox: string | null;
  cubic_capacity: number | null;
  power_hp: number | null;
  external_color: string | null;
  number_of_places: number | null;
  options: string[];
  listing_format: string | null;
  status: string;
  published_at: Date | null;
  seller_type: 'professional' | 'private';
  seller_id: number | null;
  garage_name: string | null;
  garage_phone: string | null;
  garage_website: string | null;
  city: string | null;
  zip_code: string | null;
  country: string | null;
  description: string | null;
  image_count: number;
  image_urls: string[];
  scraped_at: Date | null;
}

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

/** Lean card for search results. No contact data, ever. */
export function toListItem(r: DbListing) {
  return {
    id: r.id,
    url: r.url,
    make: r.make,
    model: r.model,
    title: r.full_name,
    year: r.manufacturing_year,
    mileageKm: r.mileage_km,
    priceEur: r.price_eur,
    strikethroughPriceEur: r.strikethrough_price_eur,
    fuel: r.fuel,
    gearbox: r.gearbox,
    powerHp: r.power_hp,
    vehicleType: r.vehicle_type,
    transaction: r.transaction_type,
    city: r.city,
    country: r.country,
    sellerType: r.seller_type,
    listingFormat: r.listing_format,
    thumbnail: r.image_urls[0] ?? null,
    imageCount: r.image_count,
    publishedAt: iso(r.published_at),
  };
}

/** Full detail. Richer specs and media, still no phone/website. */
export function toDetail(r: DbListing) {
  return {
    ...toListItem(r),
    specification: r.specification,
    category: r.category,
    manufacturingDate: iso(r.manufacturing_date),
    cubicCapacity: r.cubic_capacity,
    externalColor: r.external_color,
    numberOfPlaces: r.number_of_places,
    vatRecoverable: r.vat_recoverable,
    options: r.options,
    description: r.description,
    images: r.image_urls,
    zipCode: r.zip_code,
    // Business *name* is public shopfront info; contact is not included here.
    sellerName: r.seller_type === 'professional' ? r.garage_name : null,
    scrapedAt: iso(r.scraped_at),
  };
}

export interface ContactChannel {
  channel: 'direct' | 'relay' | 'phone_proxy';
  available: boolean;
  reason: string;
  modeled?: boolean;
  phone?: string | null;
  website?: string | null;
  endpoint?: string;
}

export interface ContactResponse {
  sellerType: 'professional' | 'private';
  name: string | null;
  options: ContactChannel[];
}

/**
 * The ONLY place contact data leaves the service, reached via the strictly
 * rate-limited reveal route. A raw number is never in any list/detail payload.
 *
 * Professional sellers get their business number directly -- shopfront details
 * are public and low-sensitivity.
 *
 * Private individuals' numbers are the GDPR-sensitive case, so they are never
 * served. Two channels are offered instead:
 *   - relay  (default, implemented): the buyer messages through Luxauto. The
 *     seller's number is never served and the buyer's own contact is shared
 *     only if they choose to. Zero marginal cost.
 *   - phone_proxy (opt-in, MODELED only): paid call/SMS masking via a telephony
 *     provider -- a rotatable proxy number, never the real one. Not provisioned
 *     here (it carries number-pool rental, per-use fees and carrier KYC); shown
 *     so the design is explicit. See ../SECURITY.md F-1.
 */
export function toContact(r: DbListing): ContactResponse {
  if (r.seller_type === 'professional') {
    return {
      sellerType: 'professional',
      name: r.garage_name,
      options: [{
        channel: 'direct',
        available: true,
        phone: r.garage_phone,
        website: r.garage_website,
        reason: 'Professional shopfront details are public business information, served directly.',
      }],
    };
  }
  return {
    sellerType: 'private',
    name: null,
    options: [
      {
        channel: 'relay',
        available: true,
        endpoint: `/v1/listings/${r.id}/contact/message`,
        reason: "Free in-app relay (default): the buyer messages through Luxauto, so the seller's number is never served and the buyer's is never exposed. No telephony cost.",
      },
      {
        channel: 'phone_proxy',
        available: false,
        modeled: true,
        phone: null,
        reason: 'Paid call/SMS masking (opt-in): a rotatable proxy number via a telephony provider, never the real number. Modeled, not provisioned -- number-pool rental + per-use fees + carrier KYC.',
      },
    ],
  };
}
