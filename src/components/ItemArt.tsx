import { useMemo } from 'react';
import type { PublicItem } from '../../shared/types.ts';
import { formatPrice, PLACEHOLDER } from '../../shared/types.ts';

/** How an item physically sits on the table: sealed box, graded slab or toploader. */
export function ItemArt({
  item,
  large = false,
  eager = false,
  priority = false,
}: {
  item: PublicItem;
  large?: boolean;
  eager?: boolean;
  /** On screen at first paint: skip lazy loading and jump the image queue. */
  priority?: boolean;
}) {
  const src = large ? item.image : item.imageSmall;
  // Stacked copies sit mostly hidden, and iOS may never lazy-load them.
  const loading = eager || priority ? 'eager' : 'lazy';
  if (item.sealed) {
    return (
      <img
        className="art-sealed"
        src={src}
        alt=""
        loading={loading}
        fetchPriority={priority ? 'high' : undefined}
        draggable={false}
        onError={imgFallback(true)}
        {...dims(item)}
      />
    );
  }
  if (item.graded) {
    const [company, ...grade] = item.graded.split(/\s+/);
    return (
      <div className="art-slab">
        <div className="slab-label">
          <span className="slab-co">{company}</span>
          <span className="slab-name">{item.name}</span>
          <span className="slab-grade">{grade.join(' ')}</span>
        </div>
        <div className="slab-well">
          <CardImg item={item} src={src} loading={loading} />
        </div>
      </div>
    );
  }
  return (
    <div className="art-toploader">
      <CardImg item={item} src={src} loading={loading} />
    </div>
  );
}

/** A card picture, with a glass ring around its stamp if it has one. */
export function CardImg({ item, src, loading = 'lazy' }: { item: PublicItem; src: string; loading?: 'lazy' | 'eager' }) {
  return (
    <span className="card-img">
      <img src={src} alt="" loading={loading} draggable={false} onError={imgFallback(false)} {...dims(item)} />
      {item.stamp && <StampGlassRing spot={item.stamp} seed={item.id} />}
    </span>
  );
}

/** onError for item pictures: swap in the "image coming soon" placeholder (once). */
export function imgFallback(sealed: boolean) {
  return (e: React.SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    const ph = sealed ? PLACEHOLDER.sealed : PLACEHOLDER.card;
    if (!img.src.endsWith(ph)) img.src = ph;
  };
}

/** Intrinsic size attributes, so the browser reserves the image's box before it loads. */
export function dims(item: PublicItem): { width?: number; height?: number } {
  return item.imageSize ? { width: item.imageSize.w, height: item.imageSize.h } : {};
}

/** A hand-drawn loop rendered as a clear glass tube: dark rim, light core, thin shine. */
function StampGlassRing({ spot, seed }: { spot: NonNullable<PublicItem['stamp']>; seed: string }) {
  const d = useMemo(() => {
    const s = tiltFor(seed, 1);
    const start = Math.PI * (0.95 + s * 0.15);
    const sweep = Math.PI * 2.18;
    const pts: string[] = [];
    for (let i = 0; i <= 64; i++) {
      const p = i / 64;
      const t = start + sweep * p;
      const r = 0.94 + 0.035 * Math.sin(3 * t + s * 4) + 0.08 * p;
      pts.push(`${(50 + 50 * r * Math.cos(t)).toFixed(2)},${(50 + 50 * r * Math.sin(t)).toFixed(2)}`);
    }
    return `M${pts.join('L')}`;
  }, [seed]);
  return (
    <svg
      className="stamp-glass"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      aria-hidden
      style={{
        left: `${spot.x - spot.w / 2}%`,
        top: `${spot.y - spot.h / 2}%`,
        width: `${spot.w}%`,
        height: `${spot.h}%`,
        transform: `rotate(${tiltFor(seed, 4)}deg)`,
      }}
    >
      <path className="glass-rim" d={d} vectorEffect="non-scaling-stroke" />
      <path className="glass-core" d={d} vectorEffect="non-scaling-stroke" />
      <path className="glass-shine" d={d} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function PriceSticker({ price, tilt = 0 }: { price: number | null; tilt?: number }) {
  return (
    <span className={`sticker-price${price == null ? ' is-offer' : ''}`} style={{ '--tilt': `${tilt}deg` } as React.CSSProperties}>
      {formatPrice(price)}
    </span>
  );
}

export function StatusTape({ status }: { status: PublicItem['status'] }) {
  if (status === 'available') return null;
  return <span className={`tape tape-${status}`}>{status === 'sold' ? 'SOLD' : 'ON HOLD'}</span>;
}

/** Small deterministic "hand-placed" tilt so stickers don't look machine-aligned. */
export function tiltFor(id: string, range = 6): number {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return ((Math.abs(h) % 1000) / 1000 - 0.5) * 2 * range;
}

export function itemAria(item: PublicItem): string {
  const status = item.status === 'sold' ? ', sold' : item.status === 'pending' ? ', on hold' : '';
  return `${item.name}${item.number ? ` ${item.number}` : ''}, ${formatPrice(item.price)}${item.qty > 1 ? `, ${item.qty} available` : ''}${status}`;
}
