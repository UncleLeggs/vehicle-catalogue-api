import type { Facets, FacetCount } from '@luxauto/shared';
import { int } from '../format.ts';

function Group({
  title,
  counts,
  active,
  onPick,
}: {
  title: string;
  counts: FacetCount[];
  active: string;
  onPick: (value: string) => void;
}) {
  if (counts.length === 0) return null;
  return (
    <div className="facet">
      <h3 className="facet__title">{title}</h3>
      <ul className="facet__list">
        {counts.slice(0, 12).map((c) => (
          <li key={c.value}>
            <button
              type="button"
              className={active === c.value ? 'facet__item facet__item--on' : 'facet__item'}
              onClick={() => onPick(active === c.value ? '' : c.value)}
            >
              <span className="facet__label">{c.value}</span>
              <span className="facet__count">{int(c.count)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function FacetSidebar({
  facets,
  make,
  fuel,
  transaction,
  onMake,
  onFuel,
  onTransaction,
}: {
  facets: Facets | null;
  make: string;
  fuel: string;
  transaction: string;
  onMake: (v: string) => void;
  onFuel: (v: string) => void;
  onTransaction: (v: string) => void;
}) {
  if (!facets) return <aside className="sidebar sidebar--loading">Loading filters…</aside>;
  return (
    <aside className="sidebar">
      <div className="sidebar__summary">
        <strong>{int(facets.total)}</strong> matching
        {facets.priceOnRequest > 0 ? (
          <span className="sidebar__sub">{int(facets.priceOnRequest)} price on request</span>
        ) : null}
      </div>
      <Group title="Make" counts={facets.byMake} active={make} onPick={onMake} />
      <Group title="Fuel" counts={facets.byFuel} active={fuel} onPick={onFuel} />
      <Group title="Transaction" counts={facets.byTransaction} active={transaction} onPick={onTransaction} />
    </aside>
  );
}
