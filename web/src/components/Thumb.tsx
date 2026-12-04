import { hue, initials } from '../format.ts';

/** A CSS-only placeholder "photo". We never load scraped image URLs: that would
 *  hotlink the source site and force a looser img-src in the CSP. A deterministic
 *  gradient keyed off the listing keeps the grid lively without any network I/O. */
export function Thumb({
  make,
  model,
  seed,
  imageCount,
  large = false,
}: {
  make: string | null;
  model: string | null;
  seed: string;
  imageCount?: number;
  large?: boolean;
}) {
  const h = hue(seed);
  const style = {
    background: `linear-gradient(135deg, hsl(${h} 45% 32%), hsl(${(h + 40) % 360} 55% 22%))`,
  };
  return (
    <div className={large ? 'thumb thumb--large' : 'thumb'} style={style} aria-hidden="true">
      <span className="thumb__mark">{initials(make, model)}</span>
      {imageCount ? <span className="thumb__count">{imageCount} 📷</span> : null}
    </div>
  );
}
