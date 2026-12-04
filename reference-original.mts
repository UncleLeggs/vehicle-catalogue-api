/**
 * luxauto.lu listing scraper — zero dependencies, Node >= 22.6
 *
 * Run:
 *   node --experimental-strip-types luxauto-scraper.mts            # Node 22.6+
 *   npx tsx luxauto-scraper.mts                                    # any Node 18+
 *
 * Options:
 *   --type moto          vehicle type in the URL (moto, voiture, ...)  [default: moto]
 *   --locale fr          site locale                                   [default: fr]
 *   --out ./out          output directory                              [default: ./luxauto-<type>]
 *   --max-pages N        stop after N search pages (handy for testing)
 *   --limit N            stop after N detail pages
 *   --concurrency N      parallel detail requests                      [default: 2]
 *   --delay MS           pause between requests per worker             [default: 1000]
 *   --no-details         only collect listing URLs from search pages
 *
 * How it works (checked against the live site on 2026-12-03):
 *   1. GET /fr/vente/<type>?page=N  — plain HTML, no cookies or RSC headers needed.
 *      Its <script type="application/ld+json"> ItemList holds numberOfItems and
 *      20 listing URLs per page.
 *   2. GET /fr/<type>/<slug>        — the detail page. The RSC payload embedded in
 *      self.__next_f.push(...) contains a full `listing` object (vehicle, price,
 *      seller, images, description). schema.org Product ld+json is the fallback.
 *
 * Output (resumable — rerun and already-scraped IDs are skipped):
 *   <out>/urls.json        all listing URLs found
 *   <out>/listings.jsonl   one JSON record per listing
 *   <out>/listings.csv     flat export, rebuilt from the JSONL at the end
 *
 * Privacy: private sellers' phone/email/name are never written. Only professional
 * sellers (garages) keep their business contact fields.
 */

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// ───────────────────────────── config ─────────────────────────────

const BASE = "https://www.luxauto.lu";
const SEARCH_SEGMENT: Record<string, string> = { fr: "vente", en: "sale", de: "verkauf", pt: "venda" };

type Options = {
  type: string;
  locale: string;
  out: string;
  maxPages: number;
  limit: number;
  concurrency: number;
  delay: number;
  details: boolean;
};

function parseArgs(argv: string[]): Options {
  const get = (name: string): string | undefined => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const type = get("type") ?? "moto";
  return {
    type,
    locale: get("locale") ?? "fr",
    out: get("out") ?? `./luxauto-${type}`,
    maxPages: Number(get("max-pages") ?? Infinity),
    limit: Number(get("limit") ?? Infinity),
    concurrency: Math.max(1, Number(get("concurrency") ?? 2)),
    delay: Math.max(0, Number(get("delay") ?? 1000)),
    details: !argv.includes("--no-details"),
  };
}

// ───────────────────────────── http ─────────────────────────────

const HEADERS = {
  accept: "text/html,application/xhtml+xml",
  "accept-language": "fr-FR,fr;q=0.9,en;q=0.8",
  "user-agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function getHtml(url: string, attempts = 4): Promise<string> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, { headers: HEADERS, redirect: "follow" });
      if (res.ok) return await res.text();
      if (res.status === 404 || res.status === 410) throw new HttpError(res.status, url);
      // 429 / 5xx → back off and retry
      const retryAfter = Number(res.headers.get("retry-after"));
      lastErr = new HttpError(res.status, url);
      await sleep(retryAfter > 0 ? retryAfter * 1000 : 2000 * 2 ** i);
    } catch (e) {
      if (e instanceof HttpError && (e.status === 404 || e.status === 410)) throw e;
      lastErr = e;
      await sleep(2000 * 2 ** i);
    }
  }
  throw lastErr;
}

class HttpError extends Error {
  status: number;
  constructor(status: number, url: string) {
    super(`HTTP ${status} for ${url}`);
    this.status = status;
  }
}

// ───────────────────────────── parsing ─────────────────────────────

/** All <script type="application/ld+json"> blocks, parsed. */
export function extractLdJson(html: string): any[] {
  const out: any[] = [];
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/g)) {
    try {
      out.push(JSON.parse(m[1]));
    } catch {
      /* ignore malformed block */
    }
  }
  return out;
}

/** Concatenated Next.js RSC flight payload from self.__next_f.push([1,"..."]) calls. */
export function extractFlight(html: string): string {
  let flight = "";
  for (const m of html.matchAll(/self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g)) {
    try {
      flight += JSON.parse(`"${m[1]}"`);
    } catch {
      /* skip chunk */
    }
  }
  return flight;
}

/** Return the balanced {...} object text starting at `start` (which must be '{'). */
function balancedObject(s: string, start: number): string | null {
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return s.slice(start, i + 1);
  }
  return null;
}

/** Resolve an RSC text row reference like "$9e" → the row's text (rows look like `\n9e:T<hexByteLen>,<text>`). */
function resolveTextRow(flight: string, ref: unknown): string | null {
  if (typeof ref !== "string" || !/^\$[0-9a-f]+$/.test(ref)) return typeof ref === "string" ? ref : null;
  const marker = `\n${ref.slice(1)}:T`;
  let i = flight.indexOf(marker);
  if (i < 0) return null;
  i += marker.length;
  const comma = flight.indexOf(",", i);
  const byteLen = parseInt(flight.slice(i, comma), 16);
  if (!Number.isFinite(byteLen)) return null;
  // Length is in UTF-8 bytes; every char is ≥1 byte, so slicing byteLen chars is always enough.
  return Buffer.from(flight.slice(comma + 1, comma + 1 + byteLen)).subarray(0, byteLen).toString("utf8");
}

/** The fully materialised `listing` object (later copies use "$9b:..." back-references). */
export function extractListing(flight: string, id: number): any | null {
  let best: any = null;
  let pos = -1;
  while ((pos = flight.indexOf('"listing":{', pos + 1)) >= 0) {
    const text = balancedObject(flight, pos + '"listing":'.length);
    if (!text) continue;
    try {
      const obj = JSON.parse(text);
      if (obj?.id !== id) continue;
      if (obj.seller && typeof obj.seller === "object") return obj; // complete copy
      best ??= obj;
    } catch {
      /* keep looking */
    }
  }
  return best;
}

const isRef = (v: unknown) => typeof v === "string" && v.startsWith("$");
const clean = (v: unknown) => (v === undefined || v === "" || v === "$undefined" || isRef(v) ? null : v);
const num = (v: unknown) => {
  const n = typeof v === "number" ? v : Number(String(v ?? "").replace(/[^\d.]/g, ""));
  return v === "" || v == null || !Number.isFinite(n) ? null : n;
};

export type ListingRecord = {
  id: number;
  url: string;
  source: "rsc" | "ld+json";
  make: string | null;
  model: string | null;
  fullName: string | null;
  specification: string | null;
  category: string | null;
  vehicleType: string | null;
  transactionType: string | null;
  manufacturingYear: number | null;
  manufacturingDate: string | null;
  mileageKm: number | null;
  priceEur: number | null;
  strikethroughPriceEur: number | null;
  vatRecoverable: boolean | null;
  fuel: string | null;
  gearbox: string | null;
  /** As entered by the seller — usually cc, sometimes cubic inches. */
  cubicCapacity: string | null;
  /** "potency" on the site; matched hp (ch) on the listings checked. */
  power: number | null;
  externalColor: string | null;
  numberOfPlaces: number | null;
  options: string[];
  listingFormat: string | null;
  status: string | null;
  publishedAt: string | null;
  sellerType: string | null;
  sellerId: number | null;
  garageName: string | null;
  garagePhone: string | null;
  garageWebsite: string | null;
  city: string | null;
  zipCode: string | null;
  country: string | null;
  description: string | null;
  imageUrls: string[];
  scrapedAt: string;
};

export function parseDetail(html: string, url: string, id: number): ListingRecord | null {
  const flight = extractFlight(html);
  const l = extractListing(flight, id);
  const scrapedAt = new Date().toISOString();

  if (l?.vehicle) {
    const v = l.vehicle;
    const s = typeof l.seller === "object" ? l.seller : {};
    const addr = s?.contact?.address ?? {};
    const isPro = s?.type && s.type !== "private";
    const price = typeof v.price === "object" ? v.price : {};
    const images: string[] = Array.isArray(v.images?.large)
      ? v.images.large.map((x: any) => x?.image).filter(Boolean)
      : Array.isArray(v.imagesResponsive)
        ? v.imagesResponsive.map((x: any) => x?.desktopImage).filter(Boolean)
        : [];
    return {
      id,
      url,
      source: "rsc",
      make: clean(v.make) as string | null,
      model: clean(v.model) as string | null,
      fullName: clean(v.fullName) as string | null,
      specification: clean(v.specification) as string | null,
      category: typeof v.category === "object" ? (v.category?.name ?? null) : null,
      vehicleType: clean(v.type) as string | null,
      transactionType: clean(v.transactionType) as string | null,
      manufacturingYear: num(v.manufacturingYear),
      manufacturingDate: clean(v.manufacturingDate) as string | null,
      mileageKm: num(v.mileage),
      priceEur: num(price.value),
      strikethroughPriceEur: num(clean(price.strikethrough)),
      vatRecoverable: typeof price.isVatRecoverable === "boolean" ? price.isVatRecoverable : null,
      fuel: clean(v.fuel) as string | null,
      gearbox: clean(v.gearbox) as string | null,
      cubicCapacity: clean(v.cubicCapacity) as string | null,
      power: num(v.potency),
      externalColor: clean(v.externalColor) as string | null,
      numberOfPlaces: num(v.numberOfPlaces),
      // [{ option: "alarme" }, { option: "top_case" }] → ["alarme", "top_case"]
      options: Array.isArray(v.options)
        ? v.options.map((o: any) => (typeof o === "string" ? o : o?.option)).filter(Boolean)
        : [],
      listingFormat: clean(l.format) as string | null,
      status: typeof l.status === "object" ? (l.status?.description ?? null) : null,
      publishedAt: typeof l.publishedAt === "object" ? (l.publishedAt?.value ?? null) : null,
      sellerType: s?.type ?? null,
      sellerId: num(s?.id),
      garageName: isPro ? (clean(s?.garageName) as string | null) : null,
      garagePhone: isPro && s?.contact?.phone?.show ? (clean(s.contact.phone.value) as string | null) : null,
      garageWebsite: isPro ? (clean(s?.website) as string | null) : null,
      city: clean(addr.city) as string | null,
      zipCode: clean(addr.zipCode) as string | null,
      country: (clean(addr.country) ?? s?.contact?.country?.value ?? null) as string | null,
      description: resolveTextRow(flight, l.description)?.replace(/\r\n/g, "\n") ?? null,
      imageUrls: images,
      scrapedAt,
    };
  }

  // Fallback: schema.org Product
  const p = extractLdJson(html).find((x) => x?.["@type"] === "Product");
  if (!p) return null;
  return {
    id,
    url,
    source: "ld+json",
    make: p.brand?.name ?? null,
    model: p.model ?? null,
    fullName: p.name ?? null,
    specification: null,
    category: p.bodyType ?? null,
    vehicleType: null,
    transactionType: null,
    manufacturingYear: num(p.vehicleModelDate),
    manufacturingDate: null,
    mileageKm: num(p.mileageFromOdometer?.value),
    priceEur: num(p.offers?.price),
    strikethroughPriceEur: null,
    vatRecoverable: null,
    fuel: p.fuelType ?? null,
    gearbox: p.vehicleTransmission ?? null,
    cubicCapacity: null,
    power: null,
    externalColor: null,
    numberOfPlaces: null,
    options: [],
    listingFormat: null,
    status: p.offers?.availability?.split("/").pop() ?? null,
    publishedAt: null,
    sellerType: null,
    sellerId: null,
    garageName: null,
    garagePhone: null,
    garageWebsite: null,
    city: null,
    zipCode: null,
    country: null,
    description: null,
    imageUrls: p.image ? [].concat(p.image) : [],
    scrapedAt,
  };
}

/** Listing URLs + total count from a search results page. */
export function parseSearchPage(html: string): { total: number | null; urls: string[] } {
  const list = extractLdJson(html).find((x) => x?.["@type"] === "ItemList");
  const urls: string[] = (list?.itemListElement ?? []).map((e: any) => e?.url).filter(Boolean);
  return { total: num(list?.numberOfItems), urls };
}

/** ld+json URLs look like /fr/sale/moto/<slug>; the working detail URL is /fr/moto/<slug>. */
function toDetail(url: string, opts: Options): { id: number; slug: string; url: string } | null {
  const slug = url.split("?")[0].split("/").filter(Boolean).pop() ?? "";
  const m = slug.match(/-(\d+)$/);
  if (!m) return null;
  return { id: Number(m[1]), slug, url: `${BASE}/${opts.locale}/${opts.type}/${slug}` };
}

// ───────────────────────────── csv ─────────────────────────────

function toCsv(rows: ListingRecord[]): string {
  if (!rows.length) return "";
  // union of keys across all rows, in first-seen order
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))] as (keyof ListingRecord)[];
  const esc = (v: unknown) => {
    const s = v == null ? "" : Array.isArray(v) ? v.join(" | ") : String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.join(","), ...rows.map((r) => cols.map((c) => esc(r[c])).join(","))].join("\n") + "\n";
}

// ───────────────────────────── main ─────────────────────────────

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  mkdirSync(opts.out, { recursive: true });
  const urlsFile = join(opts.out, "urls.json");
  const jsonlFile = join(opts.out, "listings.jsonl");
  const csvFile = join(opts.out, "listings.csv");
  const segment = SEARCH_SEGMENT[opts.locale] ?? "vente";

  // 1) search pages → listing URLs
  const found = new Map<number, { id: number; slug: string; url: string }>();
  let totalPages = Infinity;
  for (let page = 1; page <= Math.min(totalPages, opts.maxPages); page++) {
    const searchUrl = `${BASE}/${opts.locale}/${segment}/${opts.type}?page=${page}`;
    const { total, urls } = parseSearchPage(await getHtml(searchUrl));
    if (page === 1 && total != null && urls.length) totalPages = Math.ceil(total / urls.length);
    if (!urls.length) break;
    for (const u of urls) {
      const d = toDetail(u, opts);
      if (d) found.set(d.id, d);
    }
    console.log(`search page ${page}/${totalPages === Infinity ? "?" : totalPages} — ${found.size} listings so far`);
    await sleep(opts.delay);
  }
  writeFileSync(urlsFile, JSON.stringify([...found.values()], null, 2));
  console.log(`→ ${found.size} listing URLs saved to ${urlsFile}`);
  if (!opts.details) return;

  // 2) detail pages (resumable)
  const done = new Set<number>();
  if (existsSync(jsonlFile)) {
    for (const line of readFileSync(jsonlFile, "utf8").split("\n")) {
      try {
        if (line.trim()) done.add(JSON.parse(line).id);
      } catch {
        /* partial line */
      }
    }
  }
  const queue = [...found.values()].filter((d) => !done.has(d.id)).slice(0, opts.limit);
  console.log(`${done.size} already scraped, ${queue.length} to go`);

  let ok = 0;
  let failed = 0;
  const worker = async () => {
    for (let d = queue.shift(); d; d = queue.shift()) {
      try {
        const rec = parseDetail(await getHtml(d.url), d.url, d.id);
        if (rec) {
          appendFileSync(jsonlFile, JSON.stringify(rec) + "\n");
          ok++;
        } else {
          failed++;
          console.warn(`  could not parse ${d.url}`);
        }
      } catch (e) {
        failed++;
        console.warn(`  ${(e as Error).message}`);
      }
      if ((ok + failed) % 25 === 0) console.log(`details: ${ok} ok, ${failed} failed, ${queue.length} left`);
      await sleep(opts.delay);
    }
  };
  await Promise.all(Array.from({ length: opts.concurrency }, worker));

  // 3) CSV from everything in the JSONL
  const rows: ListingRecord[] = readFileSync(jsonlFile, "utf8")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l));
  writeFileSync(csvFile, toCsv(rows));
  console.log(`done: ${ok} new, ${failed} failed. ${rows.length} total rows → ${csvFile}`);
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("luxauto-scraper.mts")) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
