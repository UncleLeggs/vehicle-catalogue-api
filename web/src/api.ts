/**
 * Typed fetch client. Every response is annotated with a type from
 * `@luxauto/shared` -- the same contract the backend's mappers are checked
 * against -- so the UI and the API cannot drift apart without a compile error.
 *
 * These are type-only imports: they are erased at build time, so the web bundle
 * has no runtime dependency on the shared package.
 */
import type {
  SearchResponse,
  ListingDetail,
  ContactResponse,
  Facets,
  MakesResponse,
  ModelsResponse,
  CountResponse,
  RelayMessageRequest,
  RelayQueued,
  ApiError,
} from '@luxauto/shared';

/** Filters the UI can set. Mirrors the server's searchQuerySchema (a subset). */
export interface Filters {
  q: string;
  make: string;
  fuel: string;
  transaction: string;
  priceMin: string;
  priceMax: string;
  yearMin: string;
  sort: SearchResponse['sort'];
}

export const EMPTY_FILTERS: Filters = {
  q: '',
  make: '',
  fuel: '',
  transaction: '',
  priceMin: '',
  priceMax: '',
  yearMin: '',
  sort: 'recent',
};

/** Build a querystring, dropping empty values and coercing the numeric ones. */
export function toQuery(f: Filters, extra: Record<string, string> = {}): string {
  const p = new URLSearchParams();
  if (f.q.trim()) p.set('q', f.q.trim());
  if (f.make) p.set('make', f.make);
  if (f.fuel) p.set('fuel', f.fuel);
  if (f.transaction) p.set('transaction', f.transaction);
  if (f.priceMin) p.set('priceMin', f.priceMin);
  if (f.priceMax) p.set('priceMax', f.priceMax);
  if (f.yearMin) p.set('yearMin', f.yearMin);
  p.set('sort', f.sort);
  for (const [k, v] of Object.entries(extra)) if (v) p.set(k, v);
  return p.toString();
}

export class ApiException extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(path, { headers: { accept: 'application/json' } });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as ApiError | null;
    throw new ApiException(res.status, body?.error ?? `Request failed (${res.status})`);
  }
  return (await res.json()) as T;
}

export const api = {
  search: (f: Filters, extra?: Record<string, string>) =>
    getJson<SearchResponse>(`/v1/listings?${toQuery(f, extra)}`),

  facets: (f: Filters) => getJson<Facets>(`/v1/listings/facets?${toQuery(f)}`),

  count: (f: Filters) => getJson<CountResponse>(`/v1/listings/count?${toQuery(f)}`),

  makes: () => getJson<MakesResponse>('/v1/makes'),

  models: (make: string) =>
    getJson<ModelsResponse>(`/v1/makes?make=${encodeURIComponent(make)}`),

  detail: (id: number) => getJson<ListingDetail>(`/v1/listings/${id}`),

  contact: (id: number) => getJson<ContactResponse>(`/v1/listings/${id}/contact`),

  async sendRelay(
    id: number,
    body: RelayMessageRequest,
  ): Promise<{ ok: true; data: RelayQueued } | { ok: false; status: number; error: string }> {
    const res = await fetch(`/v1/listings/${id}/contact/message`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body),
    });
    if (res.status === 202) return { ok: true, data: (await res.json()) as RelayQueued };
    const err = (await res.json().catch(() => null)) as ApiError | null;
    return { ok: false, status: res.status, error: err?.error ?? `Request failed (${res.status})` };
  },
};
