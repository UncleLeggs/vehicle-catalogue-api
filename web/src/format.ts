/** Small display helpers, kept out of components so they're trivially testable. */

const eur = new Intl.NumberFormat('fr-LU', {
  style: 'currency',
  currency: 'EUR',
  maximumFractionDigits: 0,
});
const num = new Intl.NumberFormat('fr-LU');

export function price(v: number | null): string {
  return v === null ? 'Price on request' : eur.format(v);
}

export function km(v: number | null): string {
  return v === null ? '—' : `${num.format(v)} km`;
}

export function int(v: number | null): string {
  return v === null ? '—' : num.format(v);
}

/** A stable hue from a string, for the placeholder "photo" tiles (no external
 *  images, so the Content-Security-Policy stays tight). */
export function hue(seed: string): number {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) % 360;
  return h;
}

export function initials(make: string | null, model: string | null): string {
  const a = (make ?? '?').trim()[0] ?? '?';
  const b = (model ?? '').trim()[0] ?? '';
  return (a + b).toUpperCase();
}
