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
