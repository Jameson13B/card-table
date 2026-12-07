import { useState, type FormEvent } from 'react';
import type { AdminOp, Path, RawBox, RawEntry } from '../../shared/admin.ts';
import { formatPrice } from '../../shared/types.ts';
import { useAdmin } from './Admin.tsx';
import { asEntry, bool, isLink, lookup, num, pathKey, productId, str, type Entry } from './api.ts';
import { Field, ItemList, SearchResults, useTcgSearch } from './Items.tsx';

/** Form fields → set ops for whatever changed. */
function diffOps(path: Path, start: Record<string, string>, draft: Record<string, string>, convert = (_k: string, v: string): unknown => v.trim() || null): AdminOp[] {
  return Object.keys(draft)
    .filter((k) => draft[k] !== start[k])
    .map((k) => ({ op: 'set', path: [...path, k], value: convert(k, draft[k]) }));
}

function useDraft(start: Record<string, string>) {
  const [draft, setDraft] = useState(start);
  const field = (key: string) => ({
    value: draft[key],
    onChange: (ev: { target: { value: string } }) => setDraft((d) => ({ ...d, [key]: ev.target.value })),
  });
  return { draft, setDraft, field };
}

// ── Boxes ──────────────────────────────────────────────────────────────────
export function BoxesTab() {
  const { state, edit, locked } = useAdmin();
  const boxes = state.inventory.boxes ?? [];
  const [name, setName] = useState('');

  async function addBox(ev: FormEvent) {
    ev.preventDefault();
    if (!name.trim()) return;
    if (await edit([{ op: 'add', path: ['boxes'], value: { name: name.trim(), cards: [] } }])) setName('');
  }

  return (
    <div className="adm-boxes">
      {state.inventory.bulk && (
        <section className="adm-box">
          <header>
            <h2>Hits box</h2>
            <span className="adm-muted">The older `bulk:` list</span>
          </header>
          <ItemList path={['bulk']} kind="single" />
        </section>
      )}
      {boxes.map((box, i) => (
        <BoxSection key={`${i}-${box.name}`} box={box} index={i} count={boxes.length} />
      ))}
      <form className="adm-add adm-add-box" onSubmit={addBox}>
        <input placeholder="New box name, e.g. “$1 box”" value={name} onChange={(e) => setName(e.target.value)} />
        <button type="submit" disabled={locked || !name.trim()}>
          Add box
        </button>
      </form>
    </div>
  );
}

function BoxSection({ box, index, count }: { box: RawBox; index: number; count: number }) {
  const { edit, locked } = useAdmin();
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState(true);
  const path: Path = ['boxes', index];
  const cards = box.cards?.length ?? 0;
  const boxPrice = num(box.price);
  const hidden = bool(box.hide, false);
  const label = str(box.label) || str(box.name).replace(/\s*box$/i, '').toUpperCase();

  return (
    <section className={`adm-box ${hidden ? 'hidden' : ''}`}>
      <header>
        <button type="button" className="adm-box-toggle" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          <span className="adm-box-label">{label}</span>
          <h2>{str(box.name) || `Box ${index + 1}`}</h2>
        </button>
        <span className="adm-muted">
          {cards} card{cards === 1 ? '' : 's'}
          {boxPrice != null && ` · all ${formatPrice(boxPrice)}`}
          {hidden && ' · hidden'}
        </span>
        <span className="adm-box-tools">
          <button type="button" className="ghost" disabled={locked || index === 0} onClick={() => edit([{ op: 'move', from: path, to: ['boxes'], index: index - 1 }])} aria-label="Move box up">
            ↑
          </button>
          <button type="button" className="ghost" disabled={locked || index === count - 1} onClick={() => edit([{ op: 'move', from: path, to: ['boxes'], index: index + 1 }])} aria-label="Move box down">
            ↓
          </button>
          <button type="button" className="ghost" onClick={() => setEditing((e) => !e)}>
            Edit box
          </button>
        </span>
      </header>
      {editing && <BoxEditor box={box} path={path} cards={cards} onDone={() => setEditing(false)} />}
      {open && <ItemList path={[...path, 'cards']} kind="single" boxPrice={boxPrice} />}
    </section>
  );
}

function BoxEditor({ box, path, cards, onDone }: { box: RawBox; path: Path; cards: number; onDone: () => void }) {
  const { edit, locked } = useAdmin();
  const noteKey = box.note == null && box.notes != null ? 'notes' : 'note';
  const start = { name: str(box.name), label: str(box.label), price: str(box.price), [noteKey]: str(box[noteKey]), hide: String(bool(box.hide, false)) };
  const { draft, field } = useDraft(start);

  async function save(ev: FormEvent) {
    ev.preventDefault();
    const ops = diffOps(path, start, draft, (k, v) => (k === 'hide' ? v === 'true' || null : k === 'price' ? (num(v) ?? (v.trim() || null)) : v.trim() || null));
    if (!ops.length || (await edit(ops))) onDone();
  }

  return (
    <form className="adm-form" onSubmit={save}>
      <Field label="Name" hint="Shown above the box">
        <input required {...field('name')} />
      </Field>
      <Field label="Label" hint="Big word on the cardboard">
        <input placeholder="from the name" {...field('label')} />
      </Field>
      <Field label="Flat price" hint="Every card in the box, unless it has its own">
        <input inputMode="decimal" placeholder="none" {...field('price')} />
      </Field>
      <Field label="Show box">
        <select {...field('hide')}>
          <option value="false">Yes</option>
          <option value="true">Hidden</option>
        </select>
      </Field>
      <Field label="Note" hint="Shown when the box is opened" wide>
        <input {...field(noteKey)} />
      </Field>
      <div className="adm-form-actions">
        <button type="submit" className="primary" disabled={locked}>
          Save box
        </button>
        <button type="button" className="ghost" onClick={onDone}>
          Cancel
        </button>
        <button
          type="button"
          className="danger"
          disabled={locked}
          onClick={() => confirm(`Delete the box “${str(box.name)}”${cards ? ` and its ${cards} card(s)` : ''}?`) && edit([{ op: 'remove', path }])}
        >
          Delete box
        </button>
      </div>
    </form>
  );
}

// ── Buying sign ────────────────────────────────────────────────────────────
export function WantedTab() {
  return (
    <div className="adm-boxes">
      <WantedList kind="singles" title="Singles" />
      <WantedList kind="sealed" title="Sealed" />
      <p className="adm-muted">Empty both lists to take the Buying sign down.</p>
    </div>
  );
}

/** `- "Wailord"` is a name; `- https://…` or `- 12345` is a link. */
const wantedEntry = (raw: RawEntry): Entry =>
  typeof raw === 'string' && !/^https?:/.test(raw.trim()) ? { name: raw } : asEntry(raw);

function WantedList({ kind, title }: { kind: 'singles' | 'sealed'; title: string }) {
  const { state, edit, locked, search } = useAdmin();
  const path: Path = ['wanted', kind];
  const list = (state.inventory.wanted?.[kind] ?? []) as RawEntry[];
  const [q, setQ] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const { results, searching } = useTcgSearch(q, kind === 'sealed' ? 'sealed' : 'cards', setErr);
  const countOf = (id: number) => list.filter((raw) => productId(wantedEntry(raw)) === id).length;

  async function addEntry(value: Record<string, unknown>, comment?: string) {
    if (note.trim()) value.note = note.trim();
    if (await edit([{ op: 'add', path, value, comment }])) {
      setQ('');
      setNote('');
    }
  }

  /** Enter / Add: a link is looked up; anything else goes on the sign as plain text. */
  async function add(ev: FormEvent) {
    ev.preventDefault();
    const text = q.trim();
    if (!text) return;
    setErr('');
    if (!isLink(text)) return addEntry({ name: text });
    try {
      const p = await lookup(text);
      await addEntry({ id: p.productId }, p.name);
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  // Before a sync, a just-added product's name is only in its `# comment`.
  const label = (e: Entry, i: number) => {
    const pid = productId(e);
    return str(e.name) || (pid ? (state.products[pid]?.name ?? state.comments[pathKey([...path, i])] ?? `Product ${pid}`) : '');
  };
  const rows = list.map((raw, i) => ({ e: wantedEntry(raw), bare: typeof raw !== 'object', i }));
  const shown = search ? rows.filter((r) => label(r.e, r.i).toLowerCase().includes(search)) : rows;

  return (
    <section className="adm-box">
      <header>
        <h2>Buying: {title}</h2>
        <span className="adm-muted">{list.length}</span>
      </header>
      <div className="adm-add">
        <form className="adm-add-wanted" onSubmit={add}>
          <input
            type="search"
            placeholder="Type a name to search, or anything to add as text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setQ('')}
            aria-label={`Add to Buying: ${title}`}
          />
          <input placeholder="Note (opt.) e.g. NM only" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Note" />
          <button type="submit" disabled={locked || !q.trim()}>
            {searching ? <span className="spin" aria-label="Searching" /> : isLink(q) ? 'Add link' : 'Add as text'}
          </button>
        </form>
        {err && <p className="adm-error">{err}</p>}
        {results && (
          <SearchResults
            results={results}
            query={q}
            busy={searching}
            countOf={countOf}
            onPick={(hit) => !locked && addEntry({ id: hit.productId }, [hit.name, hit.number].filter(Boolean).join(' '))}
            footer={
              <button type="button" className="adm-results-text" disabled={locked} onClick={() => addEntry({ name: q.trim() })}>
                Or add “{q.trim()}” as plain text (no picture)
              </button>
            }
          />
        )}
      </div>
      <div className="adm-list">
        {shown.map(({ e, bare, i }) => (
          <WantedRow key={`${i}-${JSON.stringify(e)}`} entry={e} bare={bare} path={[...path, i]} index={i} count={list.length} name={label(e, i)} />
        ))}
      </div>
    </section>
  );
}

function WantedRow({ entry, bare, path, index, count, name }: { entry: Entry; bare: boolean; path: Path; index: number; count: number; name: string }) {
  const { state, edit, locked } = useAdmin();
  const [open, setOpen] = useState(false);
  const pid = productId(entry);
  const product = pid ? state.products[pid] : undefined;
  const noteKey = entry.note == null && entry.notes != null ? 'notes' : 'note';
  const note = str(entry[noteKey]);
  const listPath = path.slice(0, -1);
  const hidden = bool(entry.hide, false);

  return (
    <article className={`adm-row ${hidden ? 'hidden' : ''}`}>
      <div className="adm-row-main wanted">
        <div className="adm-thumb">
          {pid && <img src={product?.image ?? `https://tcgplayer-cdn.tcgplayer.com/product/${pid}_in_400x400.jpg`} alt="" loading="lazy" />}
        </div>
        <button type="button" className="adm-row-name" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          <strong>{name || '(no name)'}</strong>
          <span className="adm-muted">{[product?.set, note].filter(Boolean).join(' · ')}</span>
          {hidden && (
            <span className="adm-badges">
              <span className="badge">Hidden</span>
            </span>
          )}
        </button>
        <div className="adm-quick">
          <button type="button" className="ghost" disabled={locked || index === 0} onClick={() => edit([{ op: 'move', from: path, to: listPath, index: index - 1 }])} aria-label="Move up">
            ↑
          </button>
          <button type="button" className="ghost" disabled={locked || index === count - 1} onClick={() => edit([{ op: 'move', from: path, to: listPath, index: index + 1 }])} aria-label="Move down">
            ↓
          </button>
          <button type="button" className="ghost danger" disabled={locked} onClick={() => confirm(`Remove “${name}” from the Buying sign?`) && edit([{ op: 'remove', path }])} aria-label={`Remove ${name}`}>
            ✕
          </button>
        </div>
      </div>
      {open && <WantedEditor entry={entry} bare={bare} path={path} noteKey={noteKey} onDone={() => setOpen(false)} />}
    </article>
  );
}

function WantedEditor({ entry, bare, path, noteKey, onDone }: { entry: Entry; bare: boolean; path: Path; noteKey: string; onDone: () => void }) {
  const { edit, locked } = useAdmin();
  const linkKey = entry.url != null ? 'url' : 'id';
  const start = { name: str(entry.name), [noteKey]: str(entry[noteKey]), [linkKey]: str(entry[linkKey]), hide: String(bool(entry.hide, false)) };
  const { draft, field } = useDraft(start);

  async function save(ev: FormEvent) {
    ev.preventDefault();
    let ops = diffOps(path, start, draft, (k, v) => (k === 'hide' ? v === 'true' || null : k === 'id' ? (num(v) ?? (v.trim() || null)) : v.trim() || null));
    // A bare entry (`- "Wailord"` or `- https://…`) is rewritten whole as a map.
    if (bare && ops.length) {
      const value: Record<string, unknown> = { ...entry };
      for (const op of ops) {
        if (op.op !== 'set') continue;
        const key = String(op.path.at(-1));
        if (op.value == null) delete value[key];
        else value[key] = op.value;
      }
      ops = [{ op: 'set', path, value }];
    }
    if (!ops.length || (await edit(ops))) onDone();
  }

  return (
    <form className="adm-form" onSubmit={save}>
      <Field label="Name" hint="Blank uses the TCGplayer name">
        <input {...field('name')} />
      </Field>
      <Field label="Note">
        <input {...field(noteKey)} />
      </Field>
      <Field label="TCGplayer link or id" hint="Pulls in the picture">
        <input {...field(linkKey)} />
      </Field>
      <Field label="Show on sign">
        <select {...field('hide')}>
          <option value="false">Yes</option>
          <option value="true">Hidden</option>
        </select>
      </Field>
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

// ── Site + defaults ────────────────────────────────────────────────────────
export function SettingsTab() {
  const { state, edit, locked } = useAdmin();
  const site = state.inventory.site ?? {};
  const defaults = state.inventory.defaults ?? {};
  const start: Record<string, string> = {
    'site.name': str(site.name),
    'site.tagline': str(site.tagline),
    'site.email': str(site.email),
    'defaults.condition': str(defaults.condition),
    'defaults.trade': defaults.trade == null ? '' : String(bool(defaults.trade, true)),
    'defaults.qty': str(defaults.qty),
  };
  const { draft, field } = useDraft(start);
  const [saved, setSaved] = useState(false);

  async function save(ev: FormEvent) {
    ev.preventDefault();
    const ops: AdminOp[] = Object.keys(draft)
      .filter((k) => draft[k] !== start[k])
      .map((k) => {
        const v = draft[k].trim();
        const value = !v ? null : k === 'defaults.trade' ? v === 'true' : k === 'defaults.qty' ? (num(v) ?? v) : v;
        return { op: 'set', path: k.split('.'), value };
      });
    if (ops.length && (await edit(ops))) setSaved(true);
  }

  return (
    <form className="adm-form adm-settings" onSubmit={save} onChange={() => setSaved(false)}>
      <h2>Site</h2>
      <Field label="Table name">
        <input {...field('site.name')} />
      </Field>
      <Field label="Tagline">
        <input {...field('site.tagline')} />
      </Field>
      <Field label="Email" hint="For the “email me” buttons" wide>
        <input type="email" {...field('site.email')} />
      </Field>
      <h2>Defaults for every item</h2>
      <Field label="Condition">
        <select {...field('defaults.condition')}>
          <option value="">Not set (NM)</option>
          {['NM', 'LP', 'MP', 'HP', 'DMG'].map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </Field>
      <Field label="Open to trades">
        <select {...field('defaults.trade')}>
          <option value="">Not set (yes)</option>
          <option value="true">Yes</option>
          <option value="false">No</option>
        </select>
      </Field>
      <Field label="Qty">
        <input inputMode="numeric" placeholder="1" {...field('defaults.qty')} />
      </Field>
      <div className="adm-form-actions">
        <button type="submit" className="primary" disabled={locked}>
          Save settings
        </button>
        {saved && <span className="adm-muted">Saved. Sync to see it on the site.</span>}
      </div>
    </form>
  );
}
