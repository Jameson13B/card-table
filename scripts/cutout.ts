// Removes the white studio background from sealed-product photos so boxes can
// stand on the tablecloth. Flood-fills near-white pixels connected to the
// image edge (so white areas *inside* the box art are kept), feathers the
// edge slightly, trims the empty margin, and writes a WebP with alpha.

import sharp from 'sharp';

const WHITE = 248; // every channel at or above this counts as background
const FRINGE = 222; // light, neutral pixels touching the background are edge halo

export async function cutout(src: string, dest: string, maxSize: number): Promise<void> {
  const { data, info } = await sharp(src).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const isBg = (i: number) => data[i * 3] >= WHITE && data[i * 3 + 1] >= WHITE && data[i * 3 + 2] >= WHITE;

  const alpha = Buffer.alloc(w * h, 255);

  // Some listings are flat, full-bleed scans of the box front with no studio
  // background at all. Flood-filling those eats any white art touching the
  // edge (e.g. the 30th Celebration UPC), so only cut out when the corners
  // are background; otherwise keep the image fully opaque.
  const corners = [0, w - 1, (h - 1) * w, h * w - 1].filter(isBg).length;
  const studioShot = corners >= 3;

  const stack: number[] = [];
  const push = (i: number) => {
    if (studioShot && alpha[i] === 255 && isBg(i)) {
      alpha[i] = 0;
      stack.push(i);
    }
  };
  for (let x = 0; x < w; x++) {
    push(x);
    push((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    push(y * w);
    push(y * w + w - 1);
  }
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % w;
    if (x > 0) push(i - 1);
    if (x < w - 1) push(i + 1);
    if (i >= w) push(i - w);
    if (i < w * (h - 1)) push(i + w);
  }

  // Boxes with white art and no outline let the fill leak into the product
  // itself (the 30th Celebration Binder Collection lost bites out of its
  // edges). Boxes are convex, so put back anything cleared inside the
  // outline of what's left.
  if (studioShot) fillHull(alpha, w, h);

  // JPEG ringing leaves a speckled band of off-white pixels just outside the
  // product's edge that reads as a white halo on the dark table. Grow the
  // background a few rings into light, neutral pixels, then shave one more
  // pixel off everything so the edge lands on the product itself.
  if (studioShot) {
    const fringe = (i: number) => {
      const r = data[i * 3], g = data[i * 3 + 1], b = data[i * 3 + 2];
      return Math.min(r, g, b) >= FRINGE && Math.max(r, g, b) - Math.min(r, g, b) <= 14;
    };
    for (let ring = 0; ring < 3; ring++) grow(alpha, w, h, fringe);
    grow(alpha, w, h, () => true);
  }

  // Soften the 1px fringe so edges don't look jagged.
  const mask = await sharp(alpha, { raw: { width: w, height: h, channels: 1 } }).blur(0.9).extractChannel(0).raw().toBuffer();

  await sharp(data, { raw: { width: w, height: h, channels: 3 } })
    .joinChannel(mask, { raw: { width: w, height: h, channels: 1 } })
    .png()
    .toBuffer()
    .then((buf) => (studioShot ? sharp(buf).trim({ threshold: 1 }) : sharp(buf)).resize(maxSize, maxSize, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 86, alphaQuality: 90 }).toFile(dest));
}

/** Clears every opaque pixel that touches a cleared one and passes `ok`: one ring of erosion. */
function grow(alpha: Buffer, w: number, h: number, ok: (i: number) => boolean): void {
  const hit: number[] = [];
  for (let i = 0; i < w * h; i++) {
    if (alpha[i] === 0) continue;
    const x = i % w;
    const edge =
      (x > 0 && alpha[i - 1] === 0) ||
      (x < w - 1 && alpha[i + 1] === 0) ||
      (i >= w && alpha[i - w] === 0) ||
      (i < w * (h - 1) && alpha[i + w] === 0);
    if (edge && ok(i)) hit.push(i);
  }
  for (const i of hit) alpha[i] = 0;
}

/**
 * Makes every cleared pixel inside the convex hull of the product opaque again.
 * Specks too small to be part of the product don't count toward the hull.
 * Returns how many pixels were restored.
 */
function fillHull(alpha: Buffer, w: number, h: number): number {
  // Label 4-connected opaque regions and keep the big ones.
  const label = new Int32Array(w * h).fill(-1);
  const sizes: number[] = [];
  const stack: number[] = [];
  for (let start = 0; start < w * h; start++) {
    if (alpha[start] === 0 || label[start] !== -1) continue;
    const id = sizes.length;
    let size = 0;
    label[start] = id;
    stack.push(start);
    while (stack.length) {
      const i = stack.pop()!;
      size++;
      const x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j >= 0 && j < w * h && alpha[j] !== 0 && label[j] === -1) {
          label[j] = id;
          stack.push(j);
        }
      }
    }
    sizes.push(size);
  }
  const minSize = Math.max(...sizes, 0) * 0.02;

  // The leftmost and rightmost kept pixel of each row are enough to find the hull.
  const pts: [number, number][] = [];
  for (let y = 0; y < h; y++) {
    let lo = -1;
    let hi = -1;
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (alpha[i] !== 0 && sizes[label[i]] >= minSize) {
        if (lo < 0) lo = x;
        hi = x;
      }
    }
    if (lo >= 0) pts.push([lo, y], [hi, y]);
  }
  const hull = convexHull(pts);
  if (hull.length < 3) return 0;

  // Fill each row between where it crosses the hull's edges.
  let restored = 0;
  for (let y = 0; y < h; y++) {
    let lo = Infinity;
    let hi = -Infinity;
    for (let k = 0; k < hull.length; k++) {
      const [x1, y1] = hull[k];
      const [x2, y2] = hull[(k + 1) % hull.length];
      if ((y < Math.min(y1, y2)) || (y > Math.max(y1, y2))) continue;
      const xs = y1 === y2 ? [x1, x2] : [x1 + ((y - y1) * (x2 - x1)) / (y2 - y1)];
      for (const x of xs) {
        lo = Math.min(lo, x);
        hi = Math.max(hi, x);
      }
    }
    for (let x = Math.ceil(lo); x <= Math.floor(hi); x++) {
      const i = y * w + x;
      if (alpha[i] === 0) {
        alpha[i] = 255;
        restored++;
      }
    }
  }
  return restored;
}

/** Andrew's monotone chain. */
function convexHull(points: [number, number][]): [number, number][] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: [number, number][] = [];
  for (const q of p.reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}
