/** Generates a small, fully SYNTHETIC dataset so the backend runs out of the
 *  box without the (git-ignored) real crawl. Nothing here is real: ids, prices,
 *  dealer phones and websites are fabricated. Run: node scripts/make-sample.ts
 *
 *  Point SEED_DIR at ./sample-data (default) for this, or at ../data for the
 *  full crawl.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const MAKES: Record<string, string[]> = {
  VW: ['Golf', 'Passat', 'Tiguan'],
  BMW: ['Serie 3', 'X5', 'i4'],
  Mercedes: ['Classe A', 'GLC', 'EQE'],
  Audi: ['A4', 'Q5', 'e-tron'],
  Renault: ['Clio', 'Megane', 'Austral'],
  Toyota: ['Yaris', 'Corolla', 'RAV4'],
};
const FUELS = ['essence', 'diesel', 'hybride', 'electrique'];
const GEARBOXES = ['manuelle', 'automatique'];
const COLORS = ['noir', 'blanc', 'gris', 'bleu'];
const CITIES: [string, string][] = [['Luxembourg', '1111'], ['Esch-sur-Alzette', '4001'], ['Bissen', '7759'], ['Mersch', '7501']];
const OPTIONS = ['abs', 'airbags', 'climatisation', 'gps', 'camera_recul', 'sieges_ventiles', 'affichage_tete_haute', 'toit_ouvrant'];

// Deterministic PRNG so the fixture is stable across runs (easy diffs/tests).
let seed = 42;
const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const pick = <T>(xs: T[]): T => xs[Math.floor(rnd() * xs.length)]!;
const int = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));

const N = 500;
const records = Array.from({ length: N }, (_, i) => {
  const make = pick(Object.keys(MAKES));
  const model = pick(MAKES[make]!);
  const fuel = pick(FUELS);
  const year = int(2016, 2026);
  const isPro = rnd() < 0.7;
  // Spread publishedAt over recent days so keyset paging has something to walk.
  const published = new Date(Date.UTC(2026, 10, 1 + Math.floor(i / 2), 8 + (i % 12), (i * 7) % 60, 0));
  const opts = [...new Set(Array.from({ length: int(2, 5) }, () => pick(OPTIONS)))];
  const [city, zip] = pick(CITIES);
  const id = 9_000_000 + i;
  return {
    id,
    url: `https://example.test/voiture/${make.toLowerCase()}-${model.toLowerCase().replace(/ /g, '-')}-${id}`,
    vehicleType: 'voiture',
    transactionType: 'sale',
    category: 'berline',
    make,
    model,
    fullName: `${make} ${model}`,
    specification: `${int(90, 320)} ch ${fuel}`,
    manufacturingYear: year,
    manufacturingDate: `${year}-0${int(1, 9)}-01`,
    mileageKm: int(0, 180_000),
    priceEur: rnd() < 0.05 ? null : int(6_000, 95_000),
    strikethroughPriceEur: null,
    vatRecoverable: rnd() < 0.5,
    fuel,
    gearbox: pick(GEARBOXES),
    cubicCapacity: fuel === 'electrique' ? null : String(int(1000, 3000)),
    power: int(70, 400),
    externalColor: pick(COLORS),
    numberOfPlaces: 5,
    options: opts,
    listingFormat: isPro ? 'privilege' : 'standard',
    status: 'Active',
    publishedAt: published.toISOString().replace('T', ' ').slice(0, 19),
    sellerType: isPro ? 'professional' : 'private',
    sellerId: int(100_000, 999_999),
    // Fabricated dealer contact; private sellers carry none (SECURITY.md F-1).
    garageName: isPro ? `Garage ${make} ${city}` : null,
    garagePhone: isPro ? `352200000${String(int(10, 99))}` : null,
    garageWebsite: isPro ? `https://example-garage.test/${make.toLowerCase()}` : null,
    city,
    zipCode: zip,
    country: 'LU',
    description: `Synthetic demo listing for a ${make} ${model} (${year}). Not a real vehicle.`,
    imageCount: int(3, 15),
    imageUrls: Array.from({ length: 3 }, (_, k) => `https://example.test/img/${id}_${k}.jpg`),
    scrapedAt: new Date().toISOString(),
  };
});

const dir = join('sample-data', 'voiture');
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, 'listings.jsonl'), records.map((r) => JSON.stringify(r)).join('\n') + '\n');
console.log(`Wrote ${records.length} synthetic listings to ${join(dir, 'listings.jsonl')}`);
