// Types shared by the local admin API (server/admin.ts) and its page (src/admin/).

export type Path = (string | number)[];

/** Edits to inventory.yaml. Paths are YAML paths, e.g. ['boxes', 0, 'cards', 3, 'price']. */
export type AdminOp =
  /** Set a field; null or '' removes it. */
  | { op: 'set'; path: Path; value: unknown }
  /** Insert into a list (appends without an index). `comment` goes after the first field, like `id: 123  # Name`. */
  | { op: 'add'; path: Path; value: unknown; index?: number; comment?: string }
  | { op: 'remove'; path: Path }
  /** Move a list item; `index` is its position in `to` after it's been taken out of `from`. */
  | { op: 'move'; from: Path; to: Path; index?: number };

export type RawEntry = string | number | Record<string, unknown>;

export interface RawBox {
  name?: string;
  label?: string;
  note?: string;
  notes?: string;
  price?: unknown;
  hide?: unknown;
  cards?: RawEntry[];
}

export interface RawInventory {
  site?: Record<string, unknown>;
  defaults?: Record<string, unknown>;
  sealed?: RawEntry[];
  showcase?: RawEntry[];
  bulk?: RawEntry[];
  boxes?: RawBox[];
  wanted?: { singles?: RawEntry[]; sealed?: RawEntry[] };
}

/** What we know about a TCGplayer product, from the last sync (or a lookup). */
export interface AdminProduct {
  productId: number;
  name: string;
  set: string;
  number: string;
  sealed: boolean;
  marketPrice: number | null;
  image: string;
}

export interface AdminJob {
  kind: 'sync' | 'deploy' | 'commit';
  running: boolean;
  exitCode: number | null;
  startedAt: string;
  log: string;
}

export interface AdminState {
  /** Hash of inventory.yaml; edits must send it back so outside changes aren't overwritten. */
  version: string;
  inventory: RawInventory;
  /** `# comment` after each list item's id, keyed by path ("sealed.3", "boxes.0.cards.2"). */
  comments: Record<string, string>;
  products: Record<string, AdminProduct>;
  /** When data/catalog.json was last built. */
  syncedAt: string;
  /** When inventory.yaml was last written. */
  savedAt: string;
  /** Uncommitted files under inventory.yaml, data/ and public/img/. */
  gitChanges: number;
  job: AdminJob | null;
}
