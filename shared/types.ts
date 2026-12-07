// Types shared by the sync script, the API server and the frontend.

export type Section = 'sealed' | 'showcase' | 'bulk';
export type Status = 'available' | 'pending' | 'sold';

export interface SiteInfo {
  name: string;
  tagline: string;
  email: string;
}

/** Everything we know about an item. Lives in data/catalog.json (server side only). */
export interface CatalogItem {
  id: string;
  productId: number;
  tcgUrl: string;
  section: Section;
  /** Which box a bulk card is in (a BoxInfo id). Empty for sealed/showcase. */
  box: string;
  name: string;
  number: string;
  set: string;
  setCode: string;
  rarity: string;
  productType: string;
  sealed: boolean;
  releaseDate: string;
  /** TCGplayer seller count, used for the "Most traded" sort. */
  sellers: number | null;
  energyType: string[];
  image: string;
  imageSmall: string;
  /** Pixel size of the image files (large and small share an aspect), so the page can reserve space before they load. */
  imageSize: { w: number; h: number } | null;
  condition: string;
  graded: string;
  /** Where a promo/event stamp sits on the card, so we can circle it. Null when there's none. */
  stamp: StampSpot | null;
  trade: boolean;
  qty: number;
  status: Status;
  notes: string;
  /** Your asking price from inventory.yaml. */
  myPrice: number | null;
  /** TCGplayer market price at sync time (the server refreshes this daily). */
  marketPrice: number | null;
  /** If true, always use myPrice and ignore the market. */
  lockPrice: boolean;
}

/**
 * A marker circle drawn around a stamp. Percent of the card image:
 * x/y is the centre, w/h the circle's size.
 */
export interface StampSpot {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A box of cards people flip through (the `boxes:` list in inventory.yaml). */
export interface BoxInfo {
  id: string;
  /** Shown above the box and on the flip-through, e.g. "Hits box", "$1 box". */
  name: string;
  /** The big marker word on the box's label, e.g. "HITS", "$1". */
  label: string;
  /** Optional line shown when the box is opened. */
  note: string;
}

/** Something you're looking to buy (the "Buying" sign). */
export interface WantedItem {
  id: string;
  kind: 'single' | 'sealed';
  name: string;
  /** Set · number, when we know it from TCGplayer. */
  detail: string;
  image: string;
  tcgUrl: string;
  note: string;
}

export interface Catalog {
  site: SiteInfo;
  syncedAt: string;
  boxes: BoxInfo[];
  items: CatalogItem[];
  wanted: WantedItem[];
}

/** What the browser receives: one price, no breakdown. */
export type PublicItem = Omit<CatalogItem, 'myPrice' | 'marketPrice' | 'lockPrice'> & {
  price: number | null;
};

export interface PublicCatalog {
  site: SiteInfo;
  boxes: BoxInfo[];
  items: PublicItem[];
  wanted: WantedItem[];
}

/** "Image coming soon" pictures (public/img/), used when TCGplayer has no image or one fails to load. */
export const PLACEHOLDER = { card: '/img/coming-soon-card.svg', sealed: '/img/coming-soon-sealed.svg' } as const;

/** The box used for the older single `bulk:` list (and catalogs made before boxes existed). */
export const DEFAULT_BOX: BoxInfo = { id: 'hits', name: 'Hits box', label: 'HITS', note: '' };

/** cash/trade/either: they want your stuff. sell: they have something you want. */
export type Intent = 'cash' | 'trade' | 'either' | 'sell';

export interface InquiryRequest {
  name: string;
  contact: string;
  intent: Intent;
  message: string;
  /** What's in their pile and how many of each. */
  items: { id: string; qty: number }[];
  /** Honeypot: real people leave this empty. */
  website?: string;
}

/** The single displayed price: the higher of your price and the market price. */
export function finalPrice(myPrice: number | null, marketPrice: number | null, lockPrice = false): number | null {
  if (lockPrice && myPrice != null) return roundPrice(myPrice);
  const candidates = [myPrice, marketPrice].filter((p): p is number => typeof p === 'number' && p > 0);
  if (!candidates.length) return null;
  return roundPrice(Math.max(...candidates));
}

/**
 * Whole dollars only: 33¢ or less rounds down, 34¢+ rounds up
 * ($4.33 → $4, $4.34 → $5). Never rounds a priced card down to $0.
 */
function roundPrice(p: number): number {
  // Work in integer cents so float noise can't push $4.33 over the line.
  const cents = Math.round(p * 100);
  const dollars = Math.floor(cents / 100);
  const rounded = cents % 100 <= 33 ? dollars : dollars + 1;
  return Math.max(1, rounded);
}

export function formatPrice(p: number | null): string {
  if (p == null) return 'Make offer';
  const cents = Number.isInteger(p) ? 0 : 2;
  return `$${p.toLocaleString('en-US', { minimumFractionDigits: cents, maximumFractionDigits: cents })}`;
}
