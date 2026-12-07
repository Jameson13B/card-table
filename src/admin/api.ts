import type { AdminJob, AdminOp, AdminProduct, AdminState, Path, RawEntry } from '../../shared/admin.ts';
import { finalPrice } from '../../shared/types.ts';

export class Conflict extends Error {
  constructor(
    message: string,
    public state?: AdminState,
  ) {
    super(message);
  }
}

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const body = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (res.status === 409) throw new Conflict(body.error, body.state);
  if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
  return body as T;
}

export const getState = () => call<AdminState>('/admin-api/state');
export const getJob = () => call<AdminJob | null>('/admin-api/job');
export const startJob = (kind: AdminJob['kind']) => call<AdminJob>(`/admin-api/job/${kind}`, { method: 'POST' });
export const lookup = (q: string) => call<AdminProduct>(`/admin-api/lookup?q=${encodeURIComponent(q)}`);
export type SearchHit = AdminProduct & { rarity: string };
export const search = (q: string, type: 'sealed' | 'cards', signal?: AbortSignal) =>
  call<SearchHit[]>(`/admin-api/search?q=${encodeURIComponent(q)}&type=${type}`, { signal });
/** A TCGplayer product link or bare id, as opposed to a name to search for. */
export const isLink = (s: string) => /\/product\/\d+|^\s*\d+\s*$/.test(s);
export const sendOps = (version: string, ops: AdminOp[]) =>
  call<AdminState>('/admin-api/ops', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ version, ops }),
  });

// ── Reading inventory entries (same rules as scripts/sync-tcg.ts) ──────────
export type Entry = Record<string, unknown>;

export const asEntry = (e: RawEntry | undefined): Entry =>
  typeof e === 'string' || typeof e === 'number' ? { url: e } : (e ?? {});

export function productId(e: Entry): number | null {
  const s = String(e.url ?? e.id ?? '').trim();
  const m = /\/product\/(\d+)/.exec(s) ?? /^(\d+)$/.exec(s);
  return m ? Number(m[1]) : null;
}

export const str = (v: unknown) => (v == null ? '' : String(v).trim());

export function num(v: unknown): number | null {
  if (v == null || v === '') return null;
  const n = Number(String(v).replace(/[$,]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function bool(v: unknown, fallback: boolean): boolean {
  if (v == null) return fallback;
  if (typeof v === 'boolean') return v;
  return /^(true|yes|y|1)$/i.test(String(v));
}

/** The price the site will show, given the box's flat price (if any). */
export function shownPrice(e: Entry, market: number | null, boxPrice: number | null) {
  const own = num(e.price);
  const mine = own ?? boxPrice;
  const lock = e.lockPrice != null ? bool(e.lockPrice, false) : own == null && boxPrice != null;
  return { mine, lock, price: finalPrice(mine, market, lock) };
}

export const pathKey = (p: Path) => p.join('.');

export function ago(iso: string): string {
  if (!iso) return 'never';
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}
