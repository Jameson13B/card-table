import type { BoxInfo, PublicItem } from '../../shared/types.ts';
import { formatPrice } from '../../shared/types.ts';
import { TableItem } from './TableItem.tsx';
import { imgFallback } from './ItemArt.tsx';

/** Sealed items on the first shelf row(s), seen on arrival: their pictures load first. */
const FIRST_SCREEN = 4;

interface Props {
  sealed: PublicItem[];
  showcase: PublicItem[];
  boxes: { box: BoxInfo; items: PublicItem[]; matching: PublicItem[] }[];
  filtering: boolean;
  isMatch: (item: PublicItem) => boolean;
  pileQty: (id: string) => number;
  onPick: (item: PublicItem, from: HTMLElement) => void;
  onOpenBox: (id: string) => void;
  tableName: string;
}

export function Table(props: Props) {
  const { sealed, showcase, boxes, filtering, isMatch, pileQty, onPick, onOpenBox, tableName } = props;
  // While filtering, a section with nothing matching folds down to a strip so
  // the matches aren't buried below a shelf of faded items.
  const folded = (items: PublicItem[]) => filtering && !items.some(isMatch);
  const renderItems = (items: PublicItem[], priority = 0) =>
    items.map((item, i) => (
      <TableItem
        key={item.id}
        item={item}
        dimmed={!isMatch(item)}
        pileQty={pileQty(item.id)}
        onPick={onPick}
        priority={i < priority}
      />
    ));

  return (
    <section className="table" aria-label="The table">
      <div className="cloth">
        {sealed.length > 0 && (
          <div className="zone zone-sealed">
            <h2 className="zone-label">Sealed</h2>
            {folded(sealed) ? (
              <p className="zone-folded">No sealed product matches</p>
            ) : (
              <div className="riser">
                <div className="tier">{renderItems(sealed, FIRST_SCREEN)}</div>
              </div>
            )}
          </div>
        )}

        <div className="zone-row">
          {showcase.length > 0 && (
            <div className="zone zone-showcase">
              <h2 className="zone-label">Showcase</h2>
              {folded(showcase) ? (
                <p className="zone-folded">Nothing in the case matches</p>
              ) : (
                <div className="glass-case">
                  <div className="case-grid">{renderItems(showcase)}</div>
                  <div className="glass-sheen" aria-hidden />
                </div>
              )}
            </div>
          )}

          {boxes.length > 0 && (
            <div className={`zone-boxes${boxes.length > 1 ? ' is-multi' : ''}`}>
              {boxes.map(({ box, items, matching }) => (
                <BulkBox key={box.id} box={box} items={items} matching={matching.length} onOpen={() => onOpenBox(box.id)} />
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="cloth-drape" aria-hidden>
        <span>{tableName}</span>
      </div>
    </section>
  );
}

interface BoxProps {
  box: BoxInfo;
  items: PublicItem[];
  matching: number;
  onOpen: () => void;
}

function BulkBox({ box, items, matching, onOpen }: BoxProps) {
  const prices = items.map((i) => i.price).filter((p): p is number => p != null);
  const low = prices.length ? Math.min(...prices) : null;
  // One price for everything ("$1 box") reads as "all $1"; otherwise "from $1".
  const flat = low != null && prices.length === items.length && prices.every((p) => p === low);
  const peeks = items.slice(0, 14);
  const filtered = matching < items.length;

  return (
    <div className="zone zone-bulk">
      <h2 className="zone-label">{box.name}</h2>
      <button
        type="button"
        className={`bulk-box${matching === 0 ? ' is-dimmed' : ''}`}
        onClick={onOpen}
        aria-label={`Flip through the ${box.name}: ${filtered ? `${matching} of ` : ''}${items.length} ${items.length === 1 ? 'card' : 'cards'}`}
      >
        <span className="bulk-cards" aria-hidden>
          {peeks.map((item, i) => (
            <span key={item.id} className="bulk-peek" style={{ '--i': i, '--n': peeks.length } as React.CSSProperties}>
              <img src={item.imageSmall} alt="" loading="lazy" draggable={false} onError={imgFallback(item.sealed)} />
            </span>
          ))}
        </span>
        <span className="bulk-front">
          <span className="bulk-label">
            <strong>{box.label}</strong>
            <span>{items.length} {items.length === 1 ? 'card' : 'cards'}</span>
            {low != null && !(flat && box.label === formatPrice(low)) && (
              <span>
                {flat ? 'all' : 'from'} {formatPrice(low)}
              </span>
            )}
          </span>
          <span className="bulk-cta">{filtered ? `${matching} match · flip through →` : 'Flip through →'}</span>
        </span>
      </button>
    </div>
  );
}
