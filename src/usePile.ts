import { useCallback, useEffect, useState } from 'react';

const KEY = 'card-table:pile';

export interface PileEntry {
  id: string;
  qty: number;
}

function read(): PileEntry[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    if (!Array.isArray(v)) return [];
    // Older piles were a plain list of ids, one copy each.
    return v.flatMap((x): PileEntry[] => {
      if (typeof x === 'string') return [{ id: x, qty: 1 }];
      if (x && typeof x.id === 'string' && Number.isInteger(x.qty) && x.qty > 0) return [{ id: x.id, qty: x.qty }];
      return [];
    });
  } catch {
    return [];
  }
}

/** The visitor's offer pile: item ids and how many of each, remembered in this browser. */
export function usePile() {
  const [entries, setEntries] = useState<PileEntry[]>(read);

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(entries));
    } catch {
      /* private mode etc.: the pile just won't persist */
    }
  }, [entries]);

  /** Add one more copy, never past `max` (how many are on the table). */
  const add = useCallback(
    (id: string, max = 1) =>
      setEntries((p) => {
        const cur = p.find((e) => e.id === id);
        if (!cur) return [...p, { id, qty: 1 }];
        return cur.qty >= max ? p : p.map((e) => (e.id === id ? { ...e, qty: e.qty + 1 } : e));
      }),
    [],
  );
  /** Set the count for an item already in the pile; 0 or less takes it out. */
  const setQty = useCallback(
    (id: string, qty: number) =>
      setEntries((p) => (qty <= 0 ? p.filter((e) => e.id !== id) : p.map((e) => (e.id === id ? { ...e, qty } : e)))),
    [],
  );
  const remove = useCallback((id: string) => setEntries((p) => p.filter((e) => e.id !== id)), []);
  const clear = useCallback(() => setEntries([]), []);
  const qtyOf = useCallback((id: string) => entries.find((e) => e.id === id)?.qty ?? 0, [entries]);
  const has = useCallback((id: string) => entries.some((e) => e.id === id), [entries]);

  return { entries, setEntries, add, setQty, remove, clear, qtyOf, has };
}
