import { useState } from 'react';
import type { ContactResponse, SellerType } from '@luxauto/shared';
import { api } from '../api.ts';

/** The contact flow, which is where the security model is visible in the UI:
 *  - dealers expose a direct business number,
 *  - private sellers never expose a number; the buyer either sends a message
 *    through the free in-app relay, or (modeled, not provisioned) would get a
 *    masking proxy number. */
export function ContactPanel({
  sellerType,
  sellerName,
  contact,
  error,
  loading,
  listingId,
  onReveal,
}: {
  sellerType: SellerType;
  sellerName: string | null;
  contact: ContactResponse | null;
  error: string | null;
  loading: boolean;
  listingId: number;
  onReveal: () => void;
}) {
  if (!contact) {
    return (
      <div className="contact">
        <button className="contact__reveal" type="button" onClick={onReveal} disabled={loading}>
          {loading ? 'Revealing…' : 'Show contact'}
        </button>
        {error ? <p className="contact__error">{error}</p> : null}
        <p className="contact__note">
          Contact details are never part of the catalogue — they load from a dedicated,
          rate-limited endpoint only when you ask.
        </p>
      </div>
    );
  }

  return (
    <div className="contact contact--open">
      <h3 className="contact__who">
        {contact.name ?? (sellerType === 'professional' ? 'Dealer' : sellerName ?? 'Private seller')}
      </h3>
      {contact.options.map((o) => {
        if (o.channel === 'direct') {
          return (
            <div key={o.channel} className="contact__row">
              {o.phone ? (
                <a className="contact__tel" href={`tel:${o.phone}`}>
                  📞 {o.phone}
                </a>
              ) : null}
              {o.website ? (
                <a className="contact__web" href={o.website} target="_blank" rel="noopener noreferrer nofollow">
                  Website ↗
                </a>
              ) : null}
            </div>
          );
        }
        if (o.channel === 'relay') {
          return <RelayForm key={o.channel} listingId={listingId} available={o.available} reason={o.reason} />;
        }
        // phone_proxy — modeled only
        return (
          <div key={o.channel} className="contact__row contact__row--modeled">
            <span className="contact__modeled-tag">Modeled</span>
            <span className="contact__reason">{o.reason}</span>
          </div>
        );
      })}
    </div>
  );
}

function RelayForm({
  listingId,
  available,
  reason,
}: {
  listingId: number;
  available: boolean;
  reason: string;
}) {
  const [message, setMessage] = useState('');
  const [replyTo, setReplyTo] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);

  if (!available) return <p className="contact__note">{reason}</p>;

  async function send() {
    if (!message.trim()) return;
    setState('sending');
    setError(null);
    const r = await api.sendRelay(listingId, { message: message.trim(), replyTo: replyTo.trim() || undefined });
    if (r.ok) {
      setState('sent');
    } else {
      setState('idle');
      setError(r.status === 429 ? 'Too many messages — please wait a moment.' : r.error);
    }
  }

  if (state === 'sent') {
    return <p className="contact__sent">✓ Message queued for the seller. They'll reply via the relay.</p>;
  }

  return (
    <div className="relay">
      <p className="contact__reason">{reason}</p>
      <textarea
        className="relay__msg"
        rows={3}
        maxLength={2000}
        placeholder="Your message to the seller…"
        value={message}
        onChange={(e) => setMessage(e.target.value)}
      />
      <input
        className="relay__reply"
        type="text"
        maxLength={200}
        placeholder="How should they reply? (email or phone, optional)"
        value={replyTo}
        onChange={(e) => setReplyTo(e.target.value)}
      />
      <button
        className="relay__send"
        type="button"
        onClick={send}
        disabled={state === 'sending' || !message.trim()}
      >
        {state === 'sending' ? 'Sending…' : 'Send message'}
      </button>
      {error ? <p className="contact__error">{error}</p> : null}
    </div>
  );
}
