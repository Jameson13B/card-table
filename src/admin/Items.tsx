import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { AdminOp, AdminProduct, Path, RawEntry } from '../../shared/admin.ts';
import { finalPrice, formatPrice, PLACEHOLDER } from '../../shared/types.ts';
import { useAdmin } from './Admin.tsx';
import { asEntry, bool, isLink, lookup, num, pathKey, productId, search, shownPrice, str, type Entry, type SearchHit } from './api.ts';

export function getIn(obj: unknown, path: Path): unknown {
  return path.reduce<unknown>((o, k) => (o == null ? undefined : (o as Record<string | number, unknown>)[k]), obj);
}

const CONDITIONS = ['NM', 'LP', 'MP', 'HP', 'DMG'];
const STATUSES = ['available', 'pending', 'sold'] as const;

/** Sealed shelf, showcase, or a box's cards. */
export function ItemList({ path, kind, boxPrice = null }: { path: Path; kind: 'sealed' | 'single'; boxPrice?: number | null }) {
  const { state, search } = useAdmin();
  const list = (getIn(state.inventory, path) as RawEntry[] | undefined) ?? [];
  const rows = list.map((raw, i) => ({ raw, i, label: labelOf(asEntry(raw), [...path, i]) }));
  const shown = search ? rows.filter((r) => r.label.toLowerCase().includes(search)) : rows;
  return (
    <div className="adm-list">
      <AddItem path={path} kind={kind} />
      {shown.map(({ raw, i }) => (
        <ItemRow key={`${i}-${JSON.stringify(raw)}`} raw={raw} path={[...path, i]} index={i} count={list.length} kind={kind} boxPrice={boxPrice} />
      ))}
      {!list.length && <p className="adm-muted">Nothing here yet. Paste a TCGplayer link above.</p>}
      {list.length > 0 && !shown.length && <p className="adm-muted">No items match “{search}”.</p>}
    </div>
  );

  function labelOf(e: Entry, p: Path) {
    const pid = productId(e);
    return str(e.name) || (pid ? state.products[pid]?.name : '') || state.comments[pathKey(p)] || '';
  }
}

function ItemRow({ raw, path, index, count, kind, boxPrice }: { raw: RawEntry; path: Path; index: number; count: number; kind: 'sealed' | 'single'; boxPrice: number | null }) {
  const { state, edit, targets, locked } = useAdmin();
  const [open, setOpen] = useState(false);
  const e = asEntry(raw);
  const pid = productId(e);
  const product = pid ? state.products[pid] : undefined;
  const defaults = state.inventory.defaults ?? {};
  const listPath = path.slice(0, -1);
  const name = str(e.name) || product?.name || state.comments[pathKey(path)] || (pid ? `Product ${pid}` : 'No product link');
  const sealed = kind === 'sealed' || product?.sealed;
  const qty = Math.max(1, Math.floor(num(e.qty) ?? num(defaults.qty) ?? 1));
  const defaultQty = Math.max(1, Math.floor(num(defaults.qty) ?? 1));
  const status = (STATUSES as readonly string[]).includes(str(e.status).toLowerCase()) ? str(e.status).toLowerCase() : 'available';
  const hidden = bool(e.hide, false);
  const market = product?.marketPrice ?? null;
  const { mine, lock, price } = shownPrice(e, market, boxPrice);
  const sub = [
    product?.set,
    product?.number && `#${product.number}`,
    !sealed && (str(e.graded) || str(e.condition) || str(defaults.condition) || 'NM'),
  ].filter(Boolean);

  const set = (key: string, value: unknown) => edit([{ op: 'set', path: [...path, key], value }]);

  return (
    <article className={`adm-row ${hidden ? 'hidden' : ''} status-${status}`}>
      <div className="adm-row-main">
        <Thumb product={product} image={str(e.image)} sealed={!!sealed} />
        <button type="button" className="adm-row-name" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          <strong>{name}</strong>
          <span className="adm-muted">{sub.join(' · ') || (pid ? 'Not synced yet' : '')}</span>
          <span className="adm-badges">
            {hidden && <span className="badge">Hidden</span>}
            {str(e.graded) && <span className="badge">{str(e.graded)}</span>}
            {!bool(e.trade, bool(defaults.trade, true)) && <span className="badge">No trade</span>}
            {str(e.notes) && <span className="badge note" title={str(e.notes)}>Note</span>}
          </span>
        </button>
        <div className="adm-price">
          <span className="adm-price-list">
            <small>Lists at</small> <strong>{formatPrice(price)}</strong>
          </span>
          <span className="adm-muted">
            Market {market == null ? '—' : `$${market.toFixed(2)}`}
          </span>
          {mine != null && (
            <span className="adm-muted">
              {lock ? '🔒 ' : ''}Yours {formatPrice(mine)}
              {!lock && market != null && market > mine ? ' (market is higher)' : ''}
            </span>
          )}
        </div>
        <div className="adm-quick">
          <span className="adm-stepper">
            <button type="button" disabled={locked || qty <= 1} onClick={() => set('qty', qty - 1 === defaultQty ? null : qty - 1)} aria-label={`One fewer ${name}`}>
              −
            </button>
            <output>{qty}</output>
            <button type="button" disabled={locked} onClick={() => set('qty', qty + 1 === defaultQty ? null : qty + 1)} aria-label={`One more ${name}`}>
              +
            </button>
          </span>
          <span className="adm-seg" role="group" aria-label="Status">
            {STATUSES.map((s) => (
              <button key={s} type="button" disabled={locked} aria-pressed={status === s} className={`s-${s}`} onClick={() => set('status', s === 'available' ? null : s)}>
                {s === 'available' ? 'Avail' : s[0].toUpperCase() + s.slice(1)}
              </button>
            ))}
          </span>
        </div>
      </div>
      {open && (
        <div className="adm-row-edit">
          <ItemEditor entry={e} path={path} sealed={!!sealed} onDone={() => setOpen(false)} />
          <div className="adm-row-tools">
            <button type="button" disabled={locked || index === 0} onClick={() => edit([{ op: 'move', from: path, to: listPath, index: index - 1 }])}>
              ↑ Up
            </button>
            <button type="button" disabled={locked || index === count - 1} onClick={() => edit([{ op: 'move', from: path, to: listPath, index: index + 1 }])}>
              ↓ Down
            </button>
            <select
              disabled={locked}
              value=""
              onChange={(ev) => {
                const t = targets[Number(ev.target.value)];
                if (t) edit([{ op: 'move', from: path, to: t.path }]);
              }}
            >
              <option value="">Move to…</option>
              {targets.map((t, i) =>
                pathKey(t.path) === pathKey(listPath) ? null : (
                  <option key={pathKey(t.path)} value={i}>
                    {t.label}
                  </option>
                ),
              )}
            </select>
            {pid && (
              <a href={`https://www.tcgplayer.com/product/${pid}`} target="_blank" rel="noreferrer">
                TCGplayer ↗
              </a>
            )}
            <button
              type="button"
              className="danger"
              disabled={locked}
              onClick={() => confirm(`Remove “${name}” from the inventory? (Use Hide to keep it in the file.)`) && edit([{ op: 'remove', path }])}
            >
              Delete
            </button>
          </div>
        </div>
      )}
    </article>
  );
}

/** Local image → TCGplayer's CDN → "image coming soon". */
function Thumb({ product, image, sealed }: { product?: AdminProduct; image?: string; sealed: boolean }) {
  const [fails, setFails] = useState(0);
  const placeholder = sealed ? PLACEHOLDER.sealed : PLACEHOLDER.card;
  const cdn = product ? `https://tcgplayer-cdn.tcgplayer.com/product/${product.productId}_in_400x400.jpg` : '';
  const chain = [image || product?.image, cdn, placeholder].filter((s, i, a): s is string => !!s && a.indexOf(s) === i);
  return (
    <div className={`adm-thumb ${sealed ? 'sealed' : ''}`}>
      <img src={chain[Math.min(fails, chain.length - 1)]} alt="" loading="lazy" onError={() => setFails((f) => (f < chain.length - 1 ? f + 1 : f))} />
    </div>
  );
}

// ── Editing one item ───────────────────────────────────────────────────────
type Draft = Record<string, string | boolean>;

/** Inventory value → form value. */
function toDraft(e: Entry): Draft {
  const stamp = e.stamp;
  return {
    price: str(e.price),
    lockPrice: bool(e.lockPrice, false),
    qty: str(e.qty),
    condition: str(e.condition),
    graded: str(e.graded),
    trade: e.trade == null ? '' : String(bool(e.trade, true)),
    hide: bool(e.hide, false),
    notes: str(e.notes),
    stamp: stamp != null && typeof stamp === 'object' ? 'custom' : str(stamp).toLowerCase(),
    name: str(e.name),
    image: str(e.image),
  };
}

/** Form value → what goes in the YAML (null removes the key). */
function fromDraft(key: string, v: string | boolean): unknown {
  if (typeof v === 'boolean') return v || null;
  const s = v.trim();
  if (!s) return null;
  if (key === 'price' || key === 'qty') return num(s) ?? s;
  if (key === 'trade' || key === 'stamp') return s === 'true' ? true : s === 'false' ? false : s;
  return s;
}

function ItemEditor({ entry, path, sealed, onDone }: { entry: Entry; path: Path; sealed: boolean; onDone: () => void }) {
  const { edit, locked, state } = useAdmin();
  const start = toDraft(entry);
  const [draft, setDraft] = useState(start);
  const defaults = state.inventory.defaults ?? {};
  const field = (key: string) => ({
    value: draft[key] as string,
    onChange: (ev: { target: { value: string } }) => setDraft((d) => ({ ...d, [key]: ev.target.value })),
  });
  const check = (key: string) => ({
    checked: draft[key] as boolean,
    onChange: (ev: { target: { checked: boolean } }) => setDraft((d) => ({ ...d, [key]: ev.target.checked })),
  });

  async function save(ev: FormEvent) {
    ev.preventDefault();
    const ops: AdminOp[] = Object.keys(draft)
      .filter((k) => draft[k] !== start[k] && !(k === 'stamp' && draft[k] === 'custom'))
      .map((k) => ({ op: 'set', path: [...path, k], value: fromDraft(k, draft[k]) }));
    if (!ops.length || (await edit(ops))) onDone();
  }

  return (
    <form className="adm-form" onSubmit={save}>
      <Field label="Your price" hint="Site shows the higher of this and market">
        <input inputMode="decimal" placeholder="market" {...field('price')} />
      </Field>
      <Field label="Qty">
        <input inputMode="numeric" placeholder={str(defaults.qty) || '1'} {...field('qty')} />
      </Field>
      <label className="adm-check">
        <input type="checkbox" {...check('lockPrice')} /> Lock price (ignore market)
      </label>
      {!sealed && (
        <>
          <Field label="Condition">
            <select {...field('condition')}>
              <option value="">Default ({str(defaults.condition) || 'NM'})</option>
              {CONDITIONS.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Field>
          <Field label="Graded" hint="e.g. PSA 10">
            <input {...field('graded')} />
          </Field>
          <Field label="Stamp circle">
            <select {...field('stamp')}>
              <option value="">Auto</option>
              <option value="false">None</option>
              <option value="true">Yes (guess spot)</option>
              <option value="art">Art, right side</option>
              <option value="art-left">Art, left side</option>
              <option value="bottom">Above weakness</option>
              {draft.stamp === 'custom' && <option value="custom">Custom spot (edit in YAML)</option>}
            </select>
          </Field>
        </>
      )}
      <Field label="Trade">
        <select {...field('trade')}>
          <option value="">Default ({bool(defaults.trade, true) ? 'yes' : 'no'})</option>
          <option value="true">Yes</option>
          <option value="false">No</option>
        </select>
      </Field>
      <Field label="Notes" hint="Shown when someone picks it up" wide>
        <textarea rows={2} {...field('notes')} />
      </Field>
      <Field label="Name override">
        <input placeholder="from TCGplayer" {...field('name')} />
      </Field>
      <Field label="Image override">
        <input placeholder="from TCGplayer" {...field('image')} />
      </Field>
      <label className="adm-check">
        <input type="checkbox" {...check('hide')} /> Hide from the table
      </label>
      <div className="adm-form-actions">
        <button type="submit" className="primary" disabled={locked}>
          Save
        </button>
        <button type="button" className="ghost" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export function Field({ label, hint, wide, children }: { label: string; hint?: string; wide?: boolean; children: ReactNode }) {
  return (
    <label className={`adm-field ${wide ? 'wide' : ''}`}>
      <span>
        {label}
        {hint && <small> · {hint}</small>}
      </span>
      {children}
    </label>
  );
}

// ── Adding: search by name, or paste a TCGplayer link ──────────────────────
function AddItem({ path, kind }: { path: Path; kind: 'sealed' | 'single' }) {
  const { edit, locked, state } = useAdmin();
  const [q, setQ] = useState('');
  const [found, setFound] = useState<AdminProduct | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [price, setPrice] = useState('');
  const [qty, setQty] = useState('');

  const list = ((getIn(state.inventory, path) as RawEntry[] | undefined) ?? []).map(asEntry);
  const countOf = (id: number) => list.filter((e) => productId(e) === id).length;
  const already = found ? countOf(found.productId) : 0;

  const { results, setResults, searching } = useTcgSearch(q, kind === 'sealed' ? 'sealed' : 'cards', setErr);
  const busyAll = busy || searching;

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    const text = q.trim();
    if (!isLink(text)) {
      if (results?.length === 1) pick(results[0]);
      return;
    }
    setBusy(true);
    setErr('');
    try {
      pick(await lookup(text));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function pick(p: AdminProduct) {
    setFound(p);
    setErr('');
  }

  function reset() {
    setQ('');
    setFound(null);
    setResults(null);
    setPrice('');
    setQty('');
    setErr('');
  }

  async function add() {
    if (!found) return;
    const value: Record<string, unknown> = { id: found.productId };
    if (num(price) != null) value.price = num(price);
    if (num(qty) != null && num(qty)! > 1) value.qty = Math.floor(num(qty)!);
    const set = found.set && !found.name.includes(found.set) ? `(${found.set})` : '';
    const label = [found.name, set, found.number && !found.name.includes(found.number) ? found.number : ''].filter(Boolean).join(' ');
    if (await edit([{ op: 'add', path, value, comment: label }])) reset();
  }

  return (
    <div className="adm-add">
      <form onSubmit={submit} role="search">
        <input
          type="search"
          placeholder={`Add ${kind === 'sealed' ? 'sealed product' : 'a card'}: type a name, or paste a TCGplayer link`}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setFound(null);
          }}
          onKeyDown={(e) => e.key === 'Escape' && reset()}
          aria-label="Search TCGplayer"
        />
        <button type="submit" disabled={busyAll || !q.trim()}>
          {busyAll ? <span className="spin" aria-label="Searching" /> : isLink(q) ? 'Look up' : 'Search'}
        </button>
      </form>
      {err && <p className="adm-error">{err}</p>}

      {results && !found && <SearchResults results={results} query={q} busy={searching} countOf={countOf} onPick={pick} />}

      {found && (
        <div className="adm-found">
          <Thumb product={found} sealed={found.sealed} />
          <div>
            <strong>{found.name}</strong>
            <span className="adm-muted">
              {[found.set, found.number && `#${found.number}`].filter(Boolean).join(' · ')} · market{' '}
              {found.marketPrice == null ? '—' : `$${found.marketPrice.toFixed(2)}`} · lists at{' '}
              <strong>{formatPrice(finalPrice(num(price), found.marketPrice))}</strong>
            </span>
            {already > 0 && <span className="adm-warn">Already in this list{already > 1 ? ` ${already}×` : ''}. Consider raising its qty instead.</span>}
            {found.sealed !== (kind === 'sealed') && (
              <span className="adm-warn">TCGplayer lists this as {found.sealed ? 'sealed product' : 'a single card'}.</span>
            )}
          </div>
          <div className="adm-found-fields">
            <input inputMode="decimal" placeholder="Price (opt.)" value={price} onChange={(e) => setPrice(e.target.value)} aria-label="Your price" />
            <input inputMode="numeric" placeholder="Qty" value={qty} onChange={(e) => setQty(e.target.value)} aria-label="Quantity" />
            <button type="button" className="primary" disabled={locked} onClick={add}>
              Add
            </button>
            <button type="button" className="ghost" onClick={() => setFound(null)} aria-label="Back to results">
              ✕
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** TCGplayer search as you type (names only; links and ids are left to the caller). */
export function useTcgSearch(q: string, type: 'sealed' | 'cards', onError: (msg: string) => void) {
  const [results, setResults] = useState<SearchHit[] | null>(null);
  const [searching, setSearching] = useState(false);
  const ticket = useRef(0);
  useEffect(() => {
    const text = q.trim();
    const n = ++ticket.current;
    if (text.length < 3 || isLink(text)) {
      setResults(null);
      setSearching(false);
      return;
    }
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      setSearching(true);
      onError('');
      try {
        const hits = await search(text, type, ctrl.signal);
        if (n === ticket.current) setResults(hits);
      } catch (e) {
        if (n === ticket.current && !ctrl.signal.aborted) onError((e as Error).message);
      } finally {
        if (n === ticket.current) setSearching(false);
      }
    }, 350);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, type]);
  return { results, setResults, searching };
}

export function SearchResults({
  results,
  query,
  busy,
  countOf,
  onPick,
  footer,
}: {
  results: SearchHit[];
  query: string;
  busy: boolean;
  countOf: (productId: number) => number;
  onPick: (hit: SearchHit) => void;
  footer?: ReactNode;
}) {
  return (
    <ul className="adm-results" aria-label="Search results">
      {results.length === 0 && !busy && <li className="adm-muted adm-results-empty">No TCGplayer products match “{query.trim()}”.</li>}
      {results.map((r) => {
        const n = countOf(r.productId);
        return (
          <li key={r.productId}>
            <button type="button" onClick={() => onPick(r)}>
              <Thumb product={r} sealed={r.sealed} />
              <span className="adm-result-text">
                <strong>{r.name}</strong>
                <span className="adm-muted">{[r.set, r.number && `#${r.number}`, r.rarity].filter(Boolean).join(' · ')}</span>
                {n > 0 && <span className="adm-warn">Already in this list{n > 1 ? ` ${n}×` : ''}</span>}
              </span>
              <span className="adm-result-price">{r.marketPrice == null ? '—' : `$${r.marketPrice.toFixed(2)}`}</span>
            </button>
          </li>
        );
      })}
      {footer && <li className="adm-results-footer">{footer}</li>}
    </ul>
  );
}
