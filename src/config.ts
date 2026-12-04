/**
 * Every knob in one place, overridable by environment variable.
 *
 * Defaults are chosen to be polite rather than fast. luxauto.lu's robots.txt
 * allows the search and detail paths (it only disallows the account, auth and
 * financing areas, which this crawler never touches) and declares no
 * `Crawl-delay`, so there is no stated limit to honour -- which is a reason to
 * pick a modest rate, not a licence to skip one. Two workers spaced a second
 * apart is about 2 req/s. See SECURITY.md for why that is deliberate.
 */

const env = process.env;

const num = (raw: string | undefined, fallback: number): number => {
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new Error(`expected a number, got ${JSON.stringify(raw)}`);
  return n;
};

export type Locale = 'fr' | 'en' | 'de' | 'pt';
export type Transaction = 'sale' | 'leasing' | 'rent';

export interface Config {
  baseUrl: string;
  locale: Locale;
  transaction: Transaction;
  concurrency: number;
  delayMs: number;
  timeoutMs: number;
  attempts: number;
  outDir: string;
  userAgent: string;
}

export const config: Config = {
  baseUrl: env.LUXAUTO_BASE_URL ?? 'https://www.luxauto.lu',
  locale: (env.LUXAUTO_LOCALE as Locale) ?? 'fr',
  transaction: (env.LUXAUTO_TRANSACTION as Transaction) ?? 'sale',
  concurrency: num(env.LUXAUTO_CONCURRENCY, 2),
  delayMs: num(env.LUXAUTO_DELAY_MS, 1000),
  timeoutMs: num(env.LUXAUTO_TIMEOUT_MS, 45_000),
  attempts: num(env.LUXAUTO_ATTEMPTS, 4),
  outDir: env.LUXAUTO_OUT ?? './data',
  userAgent: env.LUXAUTO_UA ??
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 ' +
    '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
};

export const LOCALES: readonly Locale[] = ['fr', 'en', 'de', 'pt'];

type SegmentMap = Record<string, Partial<Record<Locale, string>>>;

/**
 * The site localises *both* the transaction segment and the vehicle-type
 * segment, keyed by locale.
 *
 * This was the costly surprise to get right. An earlier version assumed only
 * the transaction segment was localised ("/fr/vente/moto and /en/sale/moto,
 * with `moto` unchanged"). It is not true: the type is localised too, and the
 * German transaction word is `kaufen`, not `verkauf`. The old table produced
 * `/de/verkauf/voiture`, which is a double miss -- wrong transaction word and
 * untranslated type -- and the German crawl 404'd at page one. Verified
 * against the site's own sitemaps (sitemaps/sitemap-models-<locale>.xml) on
 * 2026-12-03; those files are the authoritative source for this vocabulary.
 */
export const TRANSACTIONS: SegmentMap = {
  sale:    { fr: 'vente',    en: 'sale',    de: 'kaufen',  pt: 'venda' },
  leasing: { fr: 'leasing',  en: 'leasing', de: 'leasing', pt: 'leasing' },
  rent:    { fr: 'location', en: 'rent',    de: 'mieten',  pt: 'aluguer' },
};

/** Canonical type key (the French word, used everywhere internally) -> localised URL segment. */
export const TYPE_SEGMENTS: SegmentMap = {
  voiture:            { fr: 'voiture',            en: 'car',                    de: 'auto',            pt: 'carro' },
  moto:               { fr: 'moto',               en: 'motorcycle',             de: 'motorrad',        pt: 'moto' },
  utilitaire:         { fr: 'utilitaire',         en: 'van',                    de: 'nutzfahrzeug',    pt: 'utilitario' },
  quad:               { fr: 'quad',               en: 'quad',                   de: 'quad',            pt: 'quad' },
  velo:               { fr: 'velo',               en: 'bike',                   de: 'fahrrad',         pt: 'bicicleta' },
  remorque:           { fr: 'remorque',           en: 'trailer',                de: 'anhanger',        pt: 'reboque' },
  buggy:              { fr: 'buggy',               en: 'buggy',                  de: 'buggy',           pt: 'buggy' },
  camping_car:        { fr: 'camping_car',         en: 'camper_vans',            de: 'wohnmobile',      pt: 'autocaravana' },
  tracteur:           { fr: 'tracteur',           en: 'tractor',                de: 'traktor',         pt: 'trator' },
  caravane:           { fr: 'caravane',           en: 'caravan',                de: 'wohnwagen',       pt: 'caravana' },
  camion:             { fr: 'camion',             en: 'lorries',                de: 'lkw',             pt: 'camiao' },
  pneu:               { fr: 'pneu',               en: 'wheel',                  de: 'reifen',          pt: 'pneu' },
  accessoire:         { fr: 'accessoire',         en: 'accessory',              de: 'zubehor',         pt: 'acessorio' },
  accessoire_voiture: { fr: 'accessoire_voiture', en: 'car_accessories',        de: 'autozubehor',     pt: 'acessorio_carro' },
  accessoire_moto:    { fr: 'accessoire_moto',    en: 'motorcycle_accessories', de: 'motorradzubehor', pt: 'acessorio_moto' },
};

const pick = (table: SegmentMap, key: string, locale: Locale, fallbackKey: string): string =>
  table[key]?.[locale] ?? table[key]?.fr ?? table[fallbackKey]?.[locale] ?? table[fallbackKey]?.fr ?? key;

/** The transaction URL segment for a locale, e.g. (`sale`, `de`) -> `kaufen`. */
export const transactionSegment = (transaction: string, locale: Locale = config.locale): string =>
  pick(TRANSACTIONS, transaction, locale, 'sale');

/**
 * The type URL segment for a locale, e.g. (`voiture`, `en`) -> `car`.
 *
 * An unknown key falls through to the key itself rather than throwing, so a
 * type the site adds after this map was written still builds a plausible URL
 * instead of crashing the run -- the request will 404 cleanly if the guess is
 * wrong, which the crawler already treats as "not a type".
 */
export const typeSegment = (type: string, locale: Locale = config.locale): string =>
  TYPE_SEGMENTS[type]?.[locale] ?? TYPE_SEGMENTS[type]?.fr ?? type;

export { num };
