import type { Filters } from '../api.ts';
import type { Sort } from '@luxauto/shared';

const SORTS: { value: Sort; label: string }[] = [
  { value: 'recent', label: 'Most recent' },
  { value: 'price_asc', label: 'Price ↑' },
  { value: 'price_desc', label: 'Price ↓' },
  { value: 'mileage_asc', label: 'Mileage ↑' },
  { value: 'year_desc', label: 'Year ↓' },
];

export function SearchControls({
  filters,
  onChange,
  onReset,
}: {
  filters: Filters;
  onChange: (patch: Partial<Filters>) => void;
  onReset: () => void;
}) {
  return (
    <form className="controls" onSubmit={(e) => e.preventDefault()}>
      <input
        className="controls__search"
        type="search"
        placeholder="Search make, model, keyword…"
        value={filters.q}
        onChange={(e) => onChange({ q: e.target.value })}
        aria-label="Search"
      />
      <input
        className="controls__num"
        type="number"
        min={0}
        placeholder="Min €"
        value={filters.priceMin}
        onChange={(e) => onChange({ priceMin: e.target.value })}
        aria-label="Minimum price"
      />
      <input
        className="controls__num"
        type="number"
        min={0}
        placeholder="Max €"
        value={filters.priceMax}
        onChange={(e) => onChange({ priceMax: e.target.value })}
        aria-label="Maximum price"
      />
      <input
        className="controls__num"
        type="number"
        min={1900}
        max={2100}
        placeholder="Year ≥"
        value={filters.yearMin}
        onChange={(e) => onChange({ yearMin: e.target.value })}
        aria-label="Minimum year"
      />
      <select
        className="controls__sort"
        value={filters.sort}
        onChange={(e) => onChange({ sort: e.target.value as Sort })}
        aria-label="Sort order"
      >
        {SORTS.map((s) => (
          <option key={s.value} value={s.value}>
            {s.label}
          </option>
        ))}
      </select>
      <button className="controls__reset" type="button" onClick={onReset}>
        Reset
      </button>
    </form>
  );
}
