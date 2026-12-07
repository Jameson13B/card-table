// TCGplayer's public (undocumented) marketplace endpoints. No key needed, but
// they can change without notice, so every caller keeps cached data on failure.

const SEARCH_URL = 'https://mp-search-api.tcgplayer.com/v1/search/request';
const DETAILS_URL = (id: number) => `https://mp-search-api.tcgplayer.com/v2/product/${id}/details`;
export const IMAGE_URL = (id: number, size: 'large' | 'small') =>
  `https://tcgplayer-cdn.tcgplayer.com/product/${id}_in_${size === 'large' ? '1000x1000' : '400x400'}.jpg`;

const HEADERS = { 'User-Agent': 'Mozilla/5.0 (card-table catalog sync)', Accept: 'application/json' };

export interface TcgDetails {
  productId: number;
  productName: string;
  setName: string;
  setCode: string;
  number: string;
  rarity: string;
  productType: string;
  sealed: boolean;
  releaseDate: string;
  energyType: string[];
  marketPrice: number | null;
  /** How many sellers list it: a rough "how much it trades" signal, not true popularity. */
  sellers: number | null;
  fetchedAt: string;
}

export function productIdFromUrl(url: string): number | null {
  const m = /\/product\/(\d+)/.exec(url) ?? /^(\d+)$/.exec(url.trim());
  return m ? Number(m[1]) : null;
}

export async function fetchDetails(id: number): Promise<TcgDetails> {
  const res = await fetch(DETAILS_URL(id), { headers: HEADERS, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`TCGplayer details ${id}: HTTP ${res.status}`);
  const text = await res.text();
  if (!text.trim()) throw new Error(`TCGplayer details ${id}: empty response`);
  const d = JSON.parse(text);
  const attrs = d.customAttributes ?? {};
  return {
    productId: id,
    productName: String(d.productName ?? ''),
    setName: String(d.setName ?? ''),
    setCode: String(d.setCode ?? ''),
    number: String(attrs.number ?? ''),
    rarity: String(d.rarityName ?? ''),
    productType: String(d.productTypeName ?? ''),
    sealed: Boolean(d.sealed),
    releaseDate: String(attrs.releaseDate ?? '').slice(0, 10),
    energyType: Array.isArray(attrs.energyType) ? attrs.energyType.map(String) : [],
    marketPrice: typeof d.marketPrice === 'number' && d.marketPrice > 0 ? d.marketPrice : null,
    sellers: typeof d.sellers === 'number' ? d.sellers : null,
    fetchedAt: new Date().toISOString(),
  };
}

export async function downloadTo(url: string, dest: string): Promise<void> {
  const { writeFile } = await import('node:fs/promises');
  const res = await fetch(url, { headers: { 'User-Agent': HEADERS['User-Agent'] }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`image ${url}: HTTP ${res.status}`);
  await writeFile(dest, Buffer.from(await res.arrayBuffer()));
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface TcgSearchHit {
  productId: number;
  productName: string;
  setName: string;
  number: string;
  rarity: string;
  sealed: boolean;
  marketPrice: number | null;
}

/**
 * TCGplayer's site search (Pokémon only), best sellers first. `type` narrows to
 * sealed product or single cards; if that finds nothing, every product type is searched.
 */
export async function searchProducts(q: string, type: 'sealed' | 'cards' | 'all' = 'all', size = 12): Promise<TcgSearchHit[]> {
  const typeName = type === 'sealed' ? ['Sealed Products'] : type === 'cards' ? ['Cards'] : undefined;
  const body = {
    algorithm: 'sales_dismax',
    from: 0,
    size,
    filters: { term: { productLineName: ['pokemon'], ...(typeName && { productTypeName: typeName }) }, range: {}, match: {} },
    context: { cart: {}, shippingCountry: 'US', userProfile: {} },
    settings: { useFuzzySearch: true, didYouMean: {} },
    sort: {},
  };
  const res = await fetch(`${SEARCH_URL}?q=${encodeURIComponent(q)}&isList=false`, {
    method: 'POST',
    headers: { ...HEADERS, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`TCGplayer search: HTTP ${res.status}`);
  const hits = (((await res.json()) as any)?.results?.[0]?.results ?? []) as Record<string, any>[];
  if (!hits.length && type !== 'all') return searchProducts(q, 'all', size);
  return hits.map((h) => {
    const number = String(h.customAttributes?.number ?? '');
    const rarity = String(h.rarityName ?? '');
    return {
      productId: Math.round(Number(h.productId)),
      productName: String(h.productName ?? ''),
      setName: String(h.setName ?? ''),
      number,
      rarity,
      sealed: type === 'sealed' || (!number && !rarity),
      marketPrice: typeof h.marketPrice === 'number' && h.marketPrice > 0 ? h.marketPrice : null,
    };
  });
}

/** "Sylveon ex - 041/131" → "Sylveon ex" (the number is shown separately). Same rule as the sync. */
export function cleanName(productName: string, number: string): string {
  let name = productName;
  if (number) name = name.replace(` - ${number}`, '');
  return name.replace(/ - [A-Z]{0,4}\d+[a-z]?(\/[A-Z]{0,4}\d+)?(?=$| \()/, '').trim();
}
