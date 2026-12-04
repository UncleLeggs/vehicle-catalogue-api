import { useCallback, useEffect, useRef, useState } from 'react';
import type { ListingItem, Facets } from '@luxauto/shared';
import { api, EMPTY_FILTERS, type Filters } from './api.ts';
import { SearchControls } from './components/SearchControls.tsx';
import { FacetSidebar } from './components/FacetSidebar.tsx';
import { ListingCard } from './components/ListingCard.tsx';
import { DetailModal } from './components/DetailModal.tsx';

export default function App() {
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [items, setItems] = useState<ListingItem[]>([]);
  const [facets, setFacets] = useState<Facets | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);

  // A token guards against out-of-order responses: a slow first page must not
  // overwrite a newer search's results.
  const token = useRef(0);

  // Run a fresh search whenever the filters change (debounced for the free-text
  // box). Keyset for sort=recent, offset page for the secondary sorts.
  useEffect(() => {
    const mine = ++token.current;
    const run = async () => {
      setLoading(true);
      setError(null);
      try {
        const [res, f] = await Promise.all([api.search(filters), api.facets(filters)]);
        if (mine !== token.current) return;
        setItems(res.items);
        setFacets(f);
        setCursor(res.paging.mode === 'keyset' ? res.paging.nextCursor : null);
        setPage(1);
      } catch (e) {
        if (mine !== token.current) return;
        setError(e instanceof Error ? e.message : 'Search failed');
      } finally {
        if (mine === token.current) setLoading(false);
      }
    };
    const t = setTimeout(run, filters.q ? 250 : 0);
    return () => clearTimeout(t);
  }, [filters]);

  const loadMore = useCallback(async () => {
    setLoading(true);
    try {
      const extra: Record<string, string> =
        filters.sort === 'recent'
          ? cursor
            ? { cursor }
            : {}
          : { page: String(page + 1) };
      const res = await api.search(filters, extra);
      setItems((prev) => [...prev, ...res.items]);
      if (res.paging.mode === 'keyset') setCursor(res.paging.nextCursor);
      else setPage(res.paging.page);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load more');
    } finally {
      setLoading(false);
    }
  }, [filters, cursor, page]);

  const patch = (p: Partial<Filters>) => setFilters((f) => ({ ...f, ...p }));

  const hasMore =
    filters.sort === 'recent' ? cursor !== null : items.length >= page * 24 && items.length > 0;

  return (
    <div className="app">
      <header className="masthead">
        <div className="masthead__brand">
          <span className="masthead__logo">◆</span>
          <div>
            <h1>Luxauto</h1>
            <p className="masthead__tag">Reference catalogue · typed end-to-end</p>
          </div>
        </div>
        <nav className="masthead__links">
          <a href="/docs" target="_blank" rel="noopener">API docs</a>
          <a href="/openapi.json" target="_blank" rel="noopener">OpenAPI</a>
        </nav>
      </header>

      <SearchControls filters={filters} onChange={patch} onReset={() => setFilters(EMPTY_FILTERS)} />

      <div className="layout">
        <FacetSidebar
          facets={facets}
          make={filters.make}
          fuel={filters.fuel}
          transaction={filters.transaction}
          onMake={(v) => patch({ make: v })}
          onFuel={(v) => patch({ fuel: v })}
          onTransaction={(v) => patch({ transaction: v })}
        />

        <main className="results">
          {error ? <p className="results__error">{error}</p> : null}
          {!error && items.length === 0 && !loading ? (
            <p className="results__empty">No vehicles match these filters.</p>
          ) : null}

          <div className="grid">
            {items.map((item) => (
              <ListingCard key={item.id} item={item} onOpen={setOpenId} />
            ))}
          </div>

          {hasMore ? (
            <button className="results__more" type="button" onClick={loadMore} disabled={loading}>
              {loading ? 'Loading…' : 'Load more'}
            </button>
          ) : null}
          {loading && items.length === 0 ? <p className="results__loading">Searching…</p> : null}
        </main>
      </div>

      {openId !== null ? <DetailModal id={openId} onClose={() => setOpenId(null)} /> : null}

      <footer className="footer">
        A reference implementation. Catalogue data is synthetic; contact details are
        never exposed in list or detail payloads.
      </footer>
    </div>
  );
}
