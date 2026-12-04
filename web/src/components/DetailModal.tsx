import { useEffect, useState } from 'react';
import type { ListingDetail, ContactResponse } from '@luxauto/shared';
import { api, ApiException } from '../api.ts';
import { price, km, int } from '../format.ts';
import { Thumb } from './Thumb.tsx';
import { ContactPanel } from './ContactPanel.tsx';

export function DetailModal({ id, onClose }: { id: number; onClose: () => void }) {
  const [detail, setDetail] = useState<ListingDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Contact is fetched only on demand -- it is never part of the catalogue
  // payload (SECURITY.md F-1). This mirrors the server's dedicated, rate-limited
  // reveal endpoint: the number isn't "hidden in the response", it isn't in the
  // response at all until the buyer asks.
  const [contact, setContact] = useState<ContactResponse | null>(null);
  const [contactErr, setContactErr] = useState<string | null>(null);
  const [revealing, setRevealing] = useState(false);

  useEffect(() => {
    let live = true;
    setDetail(null);
    setError(null);
    setContact(null);
    setContactErr(null);
    api
      .detail(id)
      .then((d) => live && setDetail(d))
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : 'Failed to load'));
    return () => {
      live = false;
    };
  }, [id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function reveal() {
    setRevealing(true);
    setContactErr(null);
    try {
      setContact(await api.contact(id));
    } catch (e) {
      setContactErr(
        e instanceof ApiException && e.status === 429
          ? 'Too many reveals — please wait a moment.'
          : e instanceof Error
            ? e.message
            : 'Failed to load contact',
      );
    } finally {
      setRevealing(false);
    }
  }

  return (
    <div className="modal" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal__panel" onClick={(e) => e.stopPropagation()}>
        <button className="modal__close" onClick={onClose} aria-label="Close" type="button">
          ✕
        </button>

        {error ? <p className="modal__error">{error}</p> : null}
        {!detail && !error ? <p className="modal__loading">Loading…</p> : null}

        {detail ? (
          <div className="detail">
            <Thumb make={detail.make} model={detail.model} seed={String(detail.id)} large imageCount={detail.imageCount} />
            <div className="detail__main">
              <h2 className="detail__title">
                {detail.title ?? (`${detail.make ?? ''} ${detail.model ?? ''}`.trim() || 'Vehicle')}
              </h2>
              {detail.specification ? <p className="detail__spec">{detail.specification}</p> : null}
              <div className="detail__price">{price(detail.priceEur)}</div>

              <dl className="detail__grid">
                <Spec k="Year" v={detail.year} />
                <Spec k="Mileage" v={detail.mileageKm !== null ? km(detail.mileageKm) : null} />
                <Spec k="Fuel" v={detail.fuel} />
                <Spec k="Gearbox" v={detail.gearbox} />
                <Spec k="Power" v={detail.powerHp !== null ? `${int(detail.powerHp)} hp` : null} />
                <Spec k="Engine" v={detail.cubicCapacity !== null ? `${int(detail.cubicCapacity)} cc` : null} />
                <Spec k="Colour" v={detail.externalColor} />
                <Spec k="Seats" v={detail.numberOfPlaces} />
                <Spec k="Category" v={detail.category} />
                <Spec k="Location" v={[detail.city, detail.zipCode, detail.country].filter(Boolean).join(' ')} />
              </dl>

              {detail.options.length > 0 ? (
                <div className="detail__options">
                  {detail.options.slice(0, 24).map((o) => (
                    <span key={o} className="chip">
                      {o}
                    </span>
                  ))}
                </div>
              ) : null}

              {detail.description ? <p className="detail__desc">{detail.description}</p> : null}

              <ContactPanel
                sellerType={detail.sellerType}
                sellerName={detail.sellerName}
                contact={contact}
                error={contactErr}
                loading={revealing}
                listingId={detail.id}
                onReveal={reveal}
              />
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function Spec({ k, v }: { k: string; v: string | number | null }) {
  if (v === null || v === '' || v === undefined) return null;
  return (
    <div className="detail__cell">
      <dt>{k}</dt>
      <dd>{v}</dd>
    </div>
  );
}
