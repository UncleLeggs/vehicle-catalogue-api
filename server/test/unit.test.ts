/** Pure unit tests -- no database, no server. These cover the logic most worth
 *  pinning down: numeric coercion, cursor codec, and the PII projection. */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { coerceInt, wasSanitized, INT16, INT32 } from '../src/coerce.ts';
import { encodeCursor, decodeCursor } from '../src/repo/listings.repo.ts';
import { toListItem, toDetail, toContact, type DbListing } from '../src/mappers.ts';

// --- coerceInt -----------------------------------------------------------------
test('coerceInt accepts numbers and clean integer strings', () => {
  assert.equal(coerceInt(3996, INT32.min, INT32.max), 3996);
  assert.equal(coerceInt('3996', INT32.min, INT32.max), 3996);
  assert.equal(coerceInt('-5', INT32.min, INT32.max), -5);
});

test('coerceInt rejects floats, junk strings, and out-of-range values', () => {
  assert.equal(coerceInt(3.5, INT32.min, INT32.max), null);
  assert.equal(coerceInt('1,998 cc', INT32.min, INT32.max), null);
  assert.equal(coerceInt('abc', INT32.min, INT32.max), null);
  assert.equal(coerceInt(157_000_257_000, INT32.min, INT32.max), null); // the real bad mileage
  assert.equal(coerceInt(40_000, INT16.min, INT16.max), null);          // exceeds smallint
});

test('coerceInt treats absent values as null without flagging them', () => {
  assert.equal(coerceInt(undefined, INT32.min, INT32.max), null);
  assert.equal(coerceInt(null, INT32.min, INT32.max), null);
  assert.equal(wasSanitized(undefined, null), false); // absent, not sanitized
  assert.equal(wasSanitized(null, null), false);
  assert.equal(wasSanitized('bad', null), true);      // present but rejected
  assert.equal(wasSanitized(5, 5), false);            // present and kept
});

// --- cursor codec --------------------------------------------------------------
test('cursor round-trips through base64url', () => {
  const c = { t: '2026-06-01T00:00:00.000Z', id: 1963957 };
  const decoded = decodeCursor(encodeCursor(c));
  assert.deepEqual(decoded, c);
});

test('a malformed cursor decodes to null (never throws)', () => {
  assert.equal(decodeCursor('not-base64!!'), null);
  assert.equal(decodeCursor(Buffer.from('{"t":1}').toString('base64url')), null); // wrong types
  assert.equal(decodeCursor(Buffer.from('garbage').toString('base64url')), null);
});

// --- PII projection ------------------------------------------------------------
function fixture(overrides: Partial<DbListing> = {}): DbListing {
  return {
    id: 1, url: 'https://x.test/1', vehicle_type: 'voiture', transaction_type: 'sale',
    category: 'berline', make: 'BMW', model: 'X5', full_name: 'BMW X5', specification: '3.0',
    manufacturing_year: 2024, manufacturing_date: null, mileage_km: 1000, price_eur: 50000,
    strikethrough_price_eur: null, vat_recoverable: true, fuel: 'diesel', gearbox: 'automatique',
    cubic_capacity: 2993, power_hp: 286, external_color: 'noir', number_of_places: 5,
    options: ['abs'], listing_format: 'privilege', status: 'Active', published_at: new Date('2026-01-01'),
    seller_type: 'professional', seller_id: 1, garage_name: 'Garage X',
    garage_phone: '352270000', garage_website: 'https://g.test', city: 'Lux', zip_code: '1111',
    country: 'LU', description: 'desc', image_count: 3, image_urls: ['a', 'b'], scraped_at: null,
    ...overrides,
  };
}

const CONTACT_KEYS = ['phone', 'garagePhone', 'website', 'garageWebsite', 'email'];

test('toListItem exposes no contact fields and only the first image', () => {
  const item = toListItem(fixture()) as unknown as Record<string, unknown>;
  for (const k of CONTACT_KEYS) assert.ok(!(k in item), `leaked ${k}`);
  assert.equal(item.thumbnail, 'a');
  assert.ok(!('description' in item), 'list item should not carry description');
});

test('toDetail carries specs but no phone/website; business name only for pros', () => {
  const pro = toDetail(fixture()) as unknown as Record<string, unknown>;
  assert.ok(!('phone' in pro) && !('website' in pro) && !('garagePhone' in pro));
  assert.equal(pro.sellerName, 'Garage X');
  const priv = toDetail(fixture({ seller_type: 'private', garage_name: null, garage_phone: null, garage_website: null }));
  assert.equal((priv as unknown as Record<string, unknown>).sellerName, null);
});

test('toContact gives pros a direct number and private sellers two gated channels', () => {
  const pro = toContact(fixture());
  assert.equal(pro.sellerType, 'professional');
  assert.equal(pro.options.length, 1);
  assert.equal(pro.options[0]?.channel, 'direct');
  assert.equal(pro.options[0]?.phone, '352270000');

  const priv = toContact(fixture({ seller_type: 'private', garage_name: null, garage_phone: null, garage_website: null }));
  assert.equal(priv.sellerType, 'private');
  const relay = priv.options.find((o) => o.channel === 'relay');
  const proxy = priv.options.find((o) => o.channel === 'phone_proxy');
  assert.ok(relay?.available, 'relay channel is available');
  assert.ok(relay?.endpoint?.includes('/contact/message'));
  assert.equal(proxy?.available, false, 'phone proxy is modeled, not available');
  assert.equal(proxy?.modeled, true);
  // No raw number anywhere in a private seller's contact response.
  for (const o of priv.options) assert.ok(!o.phone, 'private contact must expose no number');
});
