/**
 * The record shape, declared once.
 *
 * This list is the single source of truth for what a listing record contains
 * *and* for the column order of every export. Deriving columns from
 * `Object.keys(rows[0])` instead -- which the original did -- makes the
 * spreadsheet's layout depend on which listing happened to be scraped first,
 * and silently drops any column the first row lacks.
 *
 * `kind` is what the exporters need in order to write a cell correctly: a
 * number must not be quoted as text in a spreadsheet or it cannot be summed or
 * sorted, and a list has to be flattened to one cell.
 */

export type FieldKind = 'string' | 'number' | 'boolean' | 'list';

export interface Field {
  readonly name: string;
  readonly kind: FieldKind;
  readonly label: string;
}

/** A scraped listing: every field present, typed by its `kind`. */
export type ListingRecord = Record<string, string | number | boolean | string[] | null>;

export const FIELDS: readonly Field[] = [
  { name: 'id', kind: 'number', label: 'ID' },
  { name: 'url', kind: 'string', label: 'URL' },
  { name: 'vehicleTypeSegment', kind: 'string', label: 'Type segment' },
  { name: 'source', kind: 'string', label: 'Parsed from' },

  { name: 'make', kind: 'string', label: 'Make' },
  { name: 'model', kind: 'string', label: 'Model' },
  { name: 'fullName', kind: 'string', label: 'Full name' },
  { name: 'specification', kind: 'string', label: 'Specification' },
  { name: 'category', kind: 'string', label: 'Category' },
  { name: 'vehicleType', kind: 'string', label: 'Vehicle type' },
  { name: 'transactionType', kind: 'string', label: 'Transaction' },

  { name: 'manufacturingYear', kind: 'number', label: 'Year' },
  { name: 'manufacturingDate', kind: 'string', label: 'First registration' },
  { name: 'mileageKm', kind: 'number', label: 'Mileage (km)' },

  { name: 'priceEur', kind: 'number', label: 'Price (EUR)' },
  { name: 'strikethroughPriceEur', kind: 'number', label: 'Was (EUR)' },
  { name: 'vatRecoverable', kind: 'boolean', label: 'VAT recoverable' },

  { name: 'fuel', kind: 'string', label: 'Fuel' },
  { name: 'gearbox', kind: 'string', label: 'Gearbox' },
  { name: 'cubicCapacity', kind: 'string', label: 'Cubic capacity' },
  { name: 'power', kind: 'number', label: 'Power' },
  { name: 'externalColor', kind: 'string', label: 'Colour' },
  { name: 'numberOfPlaces', kind: 'number', label: 'Seats' },
  { name: 'options', kind: 'list', label: 'Options' },

  { name: 'listingFormat', kind: 'string', label: 'Listing format' },
  { name: 'status', kind: 'string', label: 'Status' },
  { name: 'publishedAt', kind: 'string', label: 'Published' },

  { name: 'sellerType', kind: 'string', label: 'Seller type' },
  { name: 'sellerId', kind: 'number', label: 'Seller ID' },
  { name: 'garageName', kind: 'string', label: 'Garage' },
  { name: 'garagePhone', kind: 'string', label: 'Garage phone' },
  { name: 'garageWebsite', kind: 'string', label: 'Garage website' },
  { name: 'city', kind: 'string', label: 'City' },
  { name: 'zipCode', kind: 'string', label: 'Postcode' },
  { name: 'country', kind: 'string', label: 'Country' },

  { name: 'description', kind: 'string', label: 'Description' },
  { name: 'imageCount', kind: 'number', label: 'Images' },
  { name: 'imageUrls', kind: 'list', label: 'Image URLs' },
  { name: 'scrapedAt', kind: 'string', label: 'Scraped at' },
];

export const FIELD_NAMES: readonly string[] = FIELDS.map((f) => f.name);
export const FIELD_BY_NAME = new Map<string, Field>(FIELDS.map((f) => [f.name, f]));

/**
 * A record with every field present, in order, missing ones null.
 *
 * Exports read `FIELDS`, so a record is normalised on the way in rather than
 * each exporter having to cope with absent keys.
 */
export function emptyRecord(): ListingRecord {
  const r: ListingRecord = {};
  for (const f of FIELDS) r[f.name] = f.kind === 'list' ? [] : null;
  return r;
}

export function normalizeRecord(partial: Record<string, unknown> | null | undefined): ListingRecord {
  const out = emptyRecord();
  for (const f of FIELDS) {
    const v = partial?.[f.name];
    if (v === undefined) continue;
    out[f.name] = f.kind === 'list' ? (Array.isArray(v) ? (v as string[]) : []) : ((v as ListingRecord[string]) ?? null);
  }
  return out;
}
