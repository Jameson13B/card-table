import type { PublicItem } from '../../shared/types.ts';
import { ItemArt, PriceSticker, StatusTape, itemAria, tiltFor } from './ItemArt.tsx';

interface Props {
  item: PublicItem;
  dimmed: boolean;
  pileQty: number;
  onPick: (item: PublicItem, from: HTMLElement) => void;
}

/** Where the copy `depth` places back sits: nudged up-right, a touch darker. */
function stackStyle(depth: number, sealed: boolean): React.CSSProperties {
  const [dx, dy, rot] = sealed ? [12, 8, 0] : [9, 7, 2];
  return {
    transform: `translate(${depth * dx}px, ${-depth * dy}px) rotate(${depth * rot}deg)`,
    filter: `brightness(${1 - depth * 0.2})`,
  };
}

/** One thing on the table you can pick up: used by the shelf and the showcase. */
export function TableItem({ item, dimmed, pileQty, onPick }: Props) {
  const kind = item.sealed ? 'sealed' : item.graded ? 'slab' : 'single';
  // Extra copies peek out behind the top one (capped so big stacks don't sprawl).
  const behind = Math.min(Math.max(item.qty - 1, 0), 2);
  return (
    <button
      type="button"
      className={`table-item kind-${kind}${dimmed ? ' is-dimmed' : ''}${item.status === 'sold' ? ' is-sold' : ''}${behind ? ' is-stacked' : ''}`}
      data-flip-id={item.id}
      aria-label={itemAria(item)}
      tabIndex={dimmed ? -1 : 0}
      onClick={(e) => onPick(item, e.currentTarget.querySelector('img') ?? e.currentTarget)}
    >
      <span className="lift">
        <ItemArt item={item} />
        {/* Farthest copy first so each nearer one paints over it. */}
        {Array.from({ length: behind }, (_, i) => behind - i).map((depth) => (
          <span key={depth} className="stack-copy" style={stackStyle(depth, item.sealed)} aria-hidden>
            <ItemArt item={item} eager />
          </span>
        ))}
        <StatusTape status={item.status} />
        {pileQty > 0 && <span className="in-pile-tag">{pileQty > 1 ? `${pileQty} in your pile` : 'In your pile'}</span>}
        <span className="stickers">
          <PriceSticker price={item.price} tilt={tiltFor(item.id)} />
          {item.qty > 1 && <span className="sticker-qty">{item.qty} avail</span>}
        </span>
      </span>
    </button>
  );
}
