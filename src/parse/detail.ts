/**
 * A detail page -> one listing record.
 *
 * Two routes, in order of fidelity. The RSC payload is the real data and fills
 * 36 of the 39 columns. schema.org Product ld+json is the fallback: it survives
 * a front-end change that breaks the flight format, but it only carries 15
 * columns, so a run whose records are mostly `source: "ld+json"` is a warning
 * that the primary route has stopped working.
 */

import { extractFlight, extractListing, extractLdJson, resolveTextRow, type RscListing } from './rsc.ts';
import { clean, num, bool, nullIfBlank, htmlToText, country } from '../normalize.ts';
import { normalizeRecord, type ListingRecord } from '../fields.ts';

type Dict = Record<string, unknown>;
const asObj = (v: unknown): Dict => (typeof v === 'object' && v !== null ? (v as Dict) : {});

interface PostingList {
  text?: unknown;
  content?: unknown;
}
interface Posting {
  opening?: unknown;
  description?: unknown;
  lists?: PostingList[];
  additional?: unknown;
}

/**
 * The complete text of a posting.
 *
 * `description` is only the opening section. The parts a buyer actually reads
 * -- equipment, condition, history -- live in `lists`, and the closing note in
 * `additional`. On the first real listing inspected, `description` held 2,531
 * characters and `lists` a further 2,707 across four sections, so mapping the
 * description alone silently drops more than half of every listing.
 *
 * `descriptionBody` is `description` with different entity escaping and
 * `descriptionPlain` equals `descriptionBodyPlain`, so neither adds anything.
 */
export function fullDescription(posting: Posting | null | undefined): { html: string | null; text: string | null } {
  const parts: string[] = [];
  const push = (html: unknown): void => { if (nullIfBlank(html) !== null) parts.push(String(html)); };

  push(posting?.opening);
  push(posting?.description);
  for (const list of posting?.lists ?? []) {
    const heading = nullIfBlank(list?.text);
    // Kept as a heading so the section boundary survives into the plain text
    // as a line break rather than running into the previous sentence.
    if (heading !== null) push(`<h3>${heading}</h3>`);
    push(list?.content);
  }
  push(posting?.additional);

  const html = parts.join('\n');
  return { html: nullIfBlank(html), text: htmlToText(html) };
}

/** Image URLs, from whichever of the two shapes this listing uses. */
export function imageUrls(vehicle: Dict): string[] {
  const images = asObj(vehicle.images);
  const large = images.large;
  if (Array.isArray(large)) return large.map((x) => (x as Dict)?.image).filter(Boolean) as string[];
  const responsive = vehicle.imagesResponsive;
  if (Array.isArray(responsive)) return responsive.map((x) => (x as Dict)?.desktopImage).filter(Boolean) as string[];
  return [];
}

/**
 * Is this a business seller?
 *
 * Drives the privacy rule below, so it is deliberately strict: anything other
 * than a stated non-private type counts as private. An unknown seller type
 * must not open up a private individual's contact details.
 */
export const isProfessional = (seller: Dict): boolean =>
  typeof seller?.type === 'string' && seller.type !== '' && seller.type !== 'private';

export interface DetailContext {
  url: string;
  id: number;
  typeSegment?: string | null;
}

export function fromRsc(listing: RscListing, flight: string, { url, id, typeSegment }: DetailContext): ListingRecord {
  const v = asObj(listing.vehicle);
  const seller = asObj(listing.seller);
  const contact = asObj(seller.contact);
  const address = asObj(contact.address);
  const price = asObj(v.price);
  const phone = asObj(contact.phone);
  const pro = isProfessional(seller);
  const images = imageUrls(v);
  const options = v.options;

  return normalizeRecord({
    id,
    url,
    vehicleTypeSegment: typeSegment ?? null,
    source: 'rsc',

    make: clean(v.make),
    model: clean(v.model),
    fullName: clean(v.fullName),
    specification: clean(v.specification),
    category: typeof v.category === 'object' ? clean(asObj(v.category).name) : clean(v.category),
    vehicleType: clean(v.type),
    transactionType: clean(v.transactionType),

    manufacturingYear: num(v.manufacturingYear),
    manufacturingDate: clean(v.manufacturingDate),
    mileageKm: num(v.mileage),

    priceEur: num(price.value),
    strikethroughPriceEur: num(clean(price.strikethrough)),
    vatRecoverable: bool(price.isVatRecoverable),

    fuel: clean(v.fuel),
    gearbox: clean(v.gearbox),
    // Seller-entered, usually cc but sometimes cubic inches, so it stays text.
    cubicCapacity: clean(v.cubicCapacity),
    power: num(v.potency),
    externalColor: clean(v.externalColor),
    numberOfPlaces: num(v.numberOfPlaces),
    // [{ option: 'abs' }, ...] -> ['abs', ...]
    options: Array.isArray(options)
      ? options.map((o) => (typeof o === 'string' ? o : (o as Dict)?.option)).filter(Boolean)
      : [],

    listingFormat: clean(listing.format),
    status: typeof listing.status === 'object' ? clean(asObj(listing.status).description) : clean(listing.status),
    publishedAt: typeof listing.publishedAt === 'object'
      ? clean(asObj(listing.publishedAt).value)
      : clean(listing.publishedAt),

    sellerType: clean(seller.type),
    sellerId: num(seller.id),
    // The privacy rule: a private seller's name, phone and site are never
    // written. Only a business keeps its business contact details, and a phone
    // is kept only when the seller chose to show it on the page.
    garageName: pro ? clean(seller.garageName) : null,
    garagePhone: pro && phone.show ? clean(phone.value) : null,
    garageWebsite: pro ? clean(seller.website) : null,

    // Free text ("Ersange"), not a structured address, so nothing is invented
    // for region and the postcode stays a string -- leading zeros are real.
    city: clean(address.city),
    zipCode: nullIfBlank(clean(address.zipCode)),
    country: country(address.country ?? asObj(contact.country).value),

    description: resolveTextRow(flight, listing.description)?.replace(/\r\n/g, '\n') ?? null,
    imageCount: images.length,
    imageUrls: images,
    scrapedAt: new Date().toISOString(),
  });
}

interface Product {
  '@type'?: string;
  brand?: { name?: unknown };
  model?: unknown;
  name?: unknown;
  bodyType?: unknown;
  vehicleModelDate?: unknown;
  mileageFromOdometer?: { value?: unknown };
  offers?: { price?: unknown; availability?: unknown };
  fuelType?: unknown;
  vehicleTransmission?: unknown;
  image?: unknown;
}

export function fromLdJson(product: Product, { url, id, typeSegment }: DetailContext): ListingRecord {
  const availability = product.offers?.availability;
  const image = product.image;
  return normalizeRecord({
    id,
    url,
    vehicleTypeSegment: typeSegment ?? null,
    source: 'ld+json',
    make: clean(product.brand?.name),
    model: clean(product.model),
    fullName: clean(product.name),
    category: clean(product.bodyType),
    manufacturingYear: num(product.vehicleModelDate),
    mileageKm: num(product.mileageFromOdometer?.value),
    priceEur: num(product.offers?.price),
    fuel: clean(product.fuelType),
    gearbox: clean(product.vehicleTransmission),
    status: typeof availability === 'string' ? availability.split('/').pop() : null,
    imageCount: image ? ([] as unknown[]).concat(image).length : 0,
    imageUrls: image ? ([] as unknown[]).concat(image) : [],
    scrapedAt: new Date().toISOString(),
  });
}

/**
 * Parse a detail page, or return null.
 *
 * null rather than a record of nulls: a half-empty row looks like a listing
 * with no price, which is a different and much worse claim than "this page
 * could not be read".
 */
export function parseDetail(html: string, { url, id, typeSegment = null }: DetailContext): ListingRecord | null {
  const flight = extractFlight(html);
  const listing = extractListing(flight, id);
  if (listing?.vehicle) return fromRsc(listing, flight, { url, id, typeSegment });

  const product = extractLdJson(html).find(
    (x): x is Product => (x as Product)?.['@type'] === 'Product',
  );
  if (!product) return null;
  return fromLdJson(product, { url, id, typeSegment });
}
