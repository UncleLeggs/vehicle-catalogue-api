/**
 * The Luxauto API contract, shared by the backend and the web client.
 *
 * The server annotates its DTO mappers with these types, so a change to a
 * response shape is a compile error on both sides rather than a runtime
 * surprise. Types only -- no runtime code -- so the server imports them with
 * `import type` (erased at run time) and the web app bundles them.
 */

export type SellerType = 'professional' | 'private';
export type Transaction = 'sale' | 'leasing' | 'rent';
export type Sort = 'recent' | 'price_asc' | 'price_desc' | 'mileage_asc' | 'year_desc';
export type ContactChannelKind = 'direct' | 'relay' | 'phone_proxy';

/** A search-result card. Deliberately lean: no contact data, no heavy fields. */
export interface ListingItem {
  id: number;
  url: string;
  make: string | null;
  model: string | null;
  title: string | null;
  year: number | null;
  mileageKm: number | null;
  priceEur: number | null;
  strikethroughPriceEur: number | null;
  fuel: string | null;
  gearbox: string | null;
  powerHp: number | null;
  vehicleType: string;
  transaction: string;
  city: string | null;
  country: string | null;
  sellerType: SellerType;
  listingFormat: string | null;
  thumbnail: string | null;
  imageCount: number;
  publishedAt: string | null;
}

/** Full detail. Richer specs and media -- still no phone/website. */
export interface ListingDetail extends ListingItem {
  specification: string | null;
  category: string | null;
  manufacturingDate: string | null;
  cubicCapacity: number | null;
  externalColor: string | null;
  numberOfPlaces: number | null;
  vatRecoverable: boolean | null;
  options: string[];
  description: string | null;
  images: string[];
  zipCode: string | null;
  sellerName: string | null;
  scrapedAt: string | null;
}

export interface ContactChannel {
  channel: ContactChannelKind;
  available: boolean;
  reason: string;
  modeled?: boolean;
  phone?: string | null;
  website?: string | null;
  endpoint?: string;
}

export interface ContactResponse {
  sellerType: SellerType;
  name: string | null;
  options: ContactChannel[];
}

export type Paging =
  | { mode: 'keyset'; limit: number; nextCursor: string | null }
  | { mode: 'offset'; limit: number; page: number };

export interface SearchResponse {
  items: ListingItem[];
  paging: Paging;
  sort: Sort;
}

export interface FacetCount {
  value: string;
  count: number;
}

export interface Facets {
  total: number;
  priceOnRequest: number;
  byMake: FacetCount[];
  byFuel: FacetCount[];
  byTransaction: FacetCount[];
}

export interface CountResponse {
  total: number;
}

export interface MakesResponse {
  makes: FacetCount[];
}

export interface ModelsResponse {
  make: string;
  models: FacetCount[];
}

export interface RelayMessageRequest {
  message: string;
  replyTo?: string;
}

export interface RelayQueued {
  status: 'queued';
  reference: number;
}

export interface ApiError {
  error: string;
}
