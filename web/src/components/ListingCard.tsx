import type { ListingItem } from '@luxauto/shared';
import { price, km, int } from '../format.ts';
import { Thumb } from './Thumb.tsx';

export function ListingCard({
  item,
  onOpen,
}: {
  item: ListingItem;
  onOpen: (id: number) => void;
}) {
  const discounted =
    item.strikethroughPriceEur !== null &&
    item.priceEur !== null &&
    item.strikethroughPriceEur > item.priceEur;

  return (
    <button className="card" onClick={() => onOpen(item.id)} type="button">
      <Thumb make={item.make} model={item.model} seed={String(item.id)} imageCount={item.imageCount} />
      <div className="card__body">
        <div className="card__title">{item.title ?? (`${item.make ?? ''} ${item.model ?? ''}`.trim() || 'Vehicle')}</div>
        <div className="card__specs">
          <span>{item.year ?? '—'}</span>
          <span>·</span>
          <span>{km(item.mileageKm)}</span>
          {item.fuel ? (
            <>
              <span>·</span>
              <span>{item.fuel}</span>
            </>
          ) : null}
          {item.powerHp ? (
            <>
              <span>·</span>
              <span>{int(item.powerHp)} hp</span>
            </>
          ) : null}
        </div>
        <div className="card__price">
          <span className="card__price-now">{price(item.priceEur)}</span>
          {discounted ? <span className="card__price-was">{price(item.strikethroughPriceEur)}</span> : null}
        </div>
        <div className="card__foot">
          <span className={`badge badge--${item.sellerType}`}>
            {item.sellerType === 'professional' ? 'Dealer' : 'Private'}
          </span>
          <span className="card__loc">
            {[item.city, item.country].filter(Boolean).join(', ') || '—'}
          </span>
        </div>
      </div>
    </button>
  );
}
