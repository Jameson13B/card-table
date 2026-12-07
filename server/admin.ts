// Local admin API: edits inventory.yaml (keeping its comments), and runs
// sync / deploy / git commit. Only started by `npm run dev`; it is not in the
// Docker image and listens on localhost. Vite proxies /admin-api here.
//
// Env:
//   ADMIN_PORT  default 8788

import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMap, isScalar, isSeq, parseDocument, type Document, type Node } from 'yaml';
import type { Catalog } from '../shared/types.ts';
import type { AdminJob, AdminOp, AdminProduct, AdminState, Path } from '../shared/admin.ts';
import { cleanName, fetchDetails, IMAGE_URL, productIdFromUrl, searchProducts, type TcgDetails } from './tcg.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const INVENTORY = join(ROOT, 'inventory.yaml');
const CATALOG = join(ROOT, 'data', 'catalog.json');
const CACHE = join(ROOT, 'data', 'tcg-cache.json');
const PORT = Number(process.env.ADMIN_PORT ?? 8788);

const TOP_KEYS = new Set(['site', 'defaults', 'sealed', 'showcase', 'bulk', 'boxes', 'wanted']);

// ── inventory.yaml ─────────────────────────────────────────────────────────
const hash = (s: string) => createHash('sha1').update(s).digest('hex').slice(0, 12);

async function loadDoc() {
  const text = await readFile(INVENTORY, 'utf8');
  return { text, doc: parseDocument(text), version: hash(text) };
}

/**
 * The yaml library re-spaces comments ("id: 1   # x" → "id: 1 # x") and nudges
 * top-level comments. Any output line that only differs from an original line
 * by that spacing gets the original back, so saves don't churn the whole file.
 */
function keepLayout(original: string, output: string): string {
  const norm = (l: string) => l.trim().replace(/\s+#/, ' #');
  const byNorm = new Map<string, string>();
  for (const line of original.split('\n')) if (!byNorm.has(norm(line))) byNorm.set(norm(line), line);
  return output
    .split('\n')
    .map((l) => {
      const was = byNorm.get(norm(l));
      if (was == null) return l;
      // Top-level comments keep their column; everything else keeps the new indent (items can move).
      return /^\s*#/.test(l) && !/^\s/.test(was) ? was : l.match(/^\s*/)![0] + was.trimStart();
    })
    .join('\n');
}

const parentOf = (p: Path) => p.slice(0, -1);

/** Items written as a bare link (`- https://…` or `- 12345`) become `{ url: … }` so they can take fields. */
function ensureMap(doc: Document, path: Path) {
  const node = doc.getIn(path, true) as Node | undefined;
  if (!isScalar(node)) return;
  const map = doc.createNode({ url: node.value });
  const v = map.items[0].value as Node;
  if (isScalar(v)) v.comment = node.comment;
  doc.setIn(path, map);
}

function insertInto(doc: Document, listPath: Path, node: Node, index?: number) {
  let seq = doc.getIn(listPath, true) as Node | undefined;
  if (!isSeq(seq)) {
    doc.setIn(listPath, doc.createNode([]));
    seq = doc.getIn(listPath, true) as Node;
  }
  if (!isSeq(seq)) throw new Error(`not a list: ${listPath.join('.')}`);
  seq.flow = false;
  const at = index == null ? seq.items.length : Math.max(0, Math.min(index, seq.items.length));
  // Lists spaced out with blank lines (like boxes:) stay that way.
  if (seq.items.some((n) => (n as Node).spaceBefore)) node.spaceBefore = at > 0;
  seq.items.splice(at, 0, node);
}

function applyOp(doc: Document, op: AdminOp) {
  const paths = 'from' in op ? [op.from, op.to] : [op.path];
  for (const p of paths) {
    if (!p.length || !TOP_KEYS.has(String(p[0]))) throw new Error(`can't edit ${p.join('.')}`);
  }
  switch (op.op) {
    case 'set': {
      const empty = op.value == null || op.value === '';
      if (empty) {
        if (doc.hasIn(op.path)) doc.deleteIn(op.path);
        return;
      }
      ensureMap(doc, parentOf(op.path));
      const existing = doc.getIn(op.path, true) as Node | undefined;
      // Update scalars in place so a trailing `# comment` survives.
      if (isScalar(existing) && (op.value === null || typeof op.value !== 'object')) existing.value = op.value;
      else doc.setIn(op.path, doc.createNode(op.value));
      return;
    }
    case 'add': {
      const node = doc.createNode(op.value) as Node;
      if (op.comment && isMap(node) && node.items[0]) {
        const first = node.items[0].value as Node;
        if (isScalar(first)) first.comment = ` ${op.comment.replace(/\n/g, ' ')}`;
      }
      insertInto(doc, op.path, node, op.index);
      return;
    }
    case 'remove':
      doc.deleteIn(op.path);
      return;
    case 'move': {
      const node = doc.getIn(op.from, true) as Node | undefined;
      if (!node) throw new Error(`nothing at ${op.from.join('.')}`);
      doc.deleteIn(op.from);
      insertInto(doc, op.to, node, op.index);
      return;
    }
  }
}

/** The `# name` comment after each list item's id, so unsynced items still have a label. */
function itemComments(doc: Document): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (path: Path) => {
    const seq = doc.getIn(path, true) as Node | undefined;
    if (!isSeq(seq)) return;
    seq.items.forEach((item, i) => {
      let c: string | null | undefined;
      if (isScalar(item)) c = item.comment;
      else if (isMap(item)) {
        const first = (item.get('id', true) ?? item.get('url', true)) as Node | undefined;
        if (isScalar(first)) c = first.comment;
      }
      if (c?.trim()) out[[...path, i].join('.')] = c.trim();
    });
  };
  walk(['sealed']);
  walk(['showcase']);
  walk(['bulk']);
  walk(['wanted', 'singles']);
  walk(['wanted', 'sealed']);
  const boxes = doc.getIn(['boxes'], true) as Node | undefined;
  if (isSeq(boxes)) boxes.items.forEach((_, i) => walk(['boxes', i, 'cards']));
  return out;
}

// ── Product info for the list (from the last sync) ─────────────────────────
async function products(): Promise<{ products: Record<string, AdminProduct>; syncedAt: string }> {
  const out: Record<string, AdminProduct> = {};
  let syncedAt = '';
  try {
    const cache = JSON.parse(await readFile(CACHE, 'utf8')) as Record<string, TcgDetails>;
    for (const d of Object.values(cache)) out[d.productId] = fromDetails(d);
  } catch {
    /* no cache yet */
  }
  try {
    const catalog = JSON.parse(await readFile(CATALOG, 'utf8')) as Catalog;
    syncedAt = catalog.syncedAt;
    for (const i of catalog.items) {
      out[i.productId] = {
        ...out[i.productId],
        productId: i.productId,
        name: i.name,
        set: i.set,
        number: i.number,
        sealed: i.sealed,
        marketPrice: i.marketPrice,
        image: i.image.startsWith('/img/') ? i.imageSmall : IMAGE_URL(i.productId, 'small'),
      };
    }
  } catch {
    /* no catalog yet */
  }
  return { products: out, syncedAt };
}

function fromDetails(d: TcgDetails): AdminProduct {
  return {
    productId: d.productId,
    name: cleanName(d.productName, d.number),
    set: d.setName,
    number: d.number,
    sealed: d.sealed,
    marketPrice: d.marketPrice,
    image: IMAGE_URL(d.productId, 'small'),
  };
}

async function gitChanges(): Promise<number> {
  const out = await run('git', ['status', '--porcelain', '--', 'inventory.yaml', 'data', 'public/img']);
  return out.split('\n').filter(Boolean).length;
}

function run(cmd: string, args: string[]): Promise<string> {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { cwd: ROOT });
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    p.on('close', () => resolve(out));
    p.on('error', () => resolve(''));
  });
}

async function state(): Promise<AdminState> {
  const { doc, version } = await loadDoc();
  const [{ products: prods, syncedAt }, changes, st] = await Promise.all([products(), gitChanges(), stat(INVENTORY)]);
  return {
    version,
    inventory: (doc.toJS() ?? {}) as AdminState['inventory'],
    comments: itemComments(doc),
    products: prods,
    syncedAt,
    savedAt: st.mtime.toISOString(),
    gitChanges: changes,
    job: jobView(),
  };
}

// ── Jobs: sync, deploy, commit ─────────────────────────────────────────────
let job: (AdminJob & { log: string }) | null = null;

function jobView(): AdminJob | null {
  return job && { ...job, log: job.log.slice(-60_000) };
}

const JOBS: Record<AdminJob['kind'], [string, string[]]> = {
  sync: [process.execPath, ['scripts/sync-tcg.ts']],
  deploy: ['bash', ['deploy.sh']],
  commit: [
    'bash',
    [
      '-c',
      'git add -A -- inventory.yaml data public/img && ' +
        'if git diff --cached --quiet; then echo "Nothing to commit."; else git commit -m "Inventory" && git log -1 --oneline; fi',
    ],
  ],
};

function startJob(kind: AdminJob['kind']) {
  const [cmd, args] = JOBS[kind];
  const current: AdminJob & { log: string } = { kind, running: true, exitCode: null, startedAt: new Date().toISOString(), log: `$ ${kind}\n` };
  job = current;
  const p = spawn(cmd, args, { cwd: ROOT, env: { ...process.env, FORCE_COLOR: '0' } });
  const add = (d: Buffer) => {
    current.log += d.toString();
    if (current.log.length > 400_000) current.log = current.log.slice(-200_000);
  };
  p.stdout.on('data', add);
  p.stderr.on('data', add);
  p.on('error', (err) => {
    current.log += `\n${err.message}\n`;
    current.running = false;
    current.exitCode = -1;
  });
  p.on('close', (code) => {
    current.running = false;
    current.exitCode = code ?? -1;
  });
}

// ── Routes ─────────────────────────────────────────────────────────────────
const app = new Hono().basePath('/admin-api');

app.onError((err, c) => c.json({ error: err.message }, 400));

app.get('/state', async (c) => c.json(await state()));

app.post('/ops', async (c) => {
  const body = (await c.req.json()) as { version: string; ops: AdminOp[] };
  const { text, doc, version } = await loadDoc();
  if (body.version !== version) {
    return c.json({ error: 'inventory.yaml changed since you loaded it. Reloaded the latest.', state: await state() }, 409);
  }
  if (job?.running && job.kind !== 'commit') {
    return c.json({ error: `Wait for ${job.kind} to finish before editing.` }, 409);
  }
  for (const op of body.ops ?? []) applyOp(doc, op);
  if (doc.errors.length) throw new Error(doc.errors[0].message);
  await writeFile(INVENTORY, keepLayout(text, doc.toString({ lineWidth: 0 })));
  return c.json(await state());
});

app.get('/lookup', async (c) => {
  const id = productIdFromUrl(c.req.query('q') ?? '');
  if (!id) return c.json({ error: 'Paste a TCGplayer product link (…/product/123456/…) or id.' }, 400);
  try {
    return c.json(fromDetails(await fetchDetails(id)));
  } catch (err) {
    return c.json({ error: (err as Error).message, productId: id }, 502);
  }
});

app.get('/search', async (c) => {
  const q = (c.req.query('q') ?? '').trim().slice(0, 120);
  if (q.length < 2) return c.json([]);
  const type = c.req.query('type') === 'sealed' ? 'sealed' : c.req.query('type') === 'cards' ? 'cards' : 'all';
  try {
    const hits = await searchProducts(q, type);
    return c.json(
      hits.map((h): AdminProduct & { rarity: string } => ({
        productId: h.productId,
        name: cleanName(h.productName, h.number),
        set: h.setName,
        number: h.number,
        rarity: h.rarity,
        sealed: h.sealed,
        marketPrice: h.marketPrice,
        image: IMAGE_URL(h.productId, 'small'),
      })),
    );
  } catch (err) {
    return c.json({ error: (err as Error).message }, 502);
  }
});

app.get('/job', (c) => c.json(jobView()));

app.post('/job/:kind', async (c) => {
  const kind = c.req.param('kind') as AdminJob['kind'];
  if (!(kind in JOBS)) return c.json({ error: 'unknown job' }, 400);
  if (job?.running) return c.json({ error: `${job.kind} is already running.` }, 409);
  if (kind === 'deploy' && !existsSync(join(ROOT, 'deploy.sh'))) return c.json({ error: 'deploy.sh not found' }, 400);
  startJob(kind);
  return c.json(jobView());
});

serve({ fetch: app.fetch, port: PORT, hostname: '127.0.0.1' }, (info) => {
  console.log(`admin api on 127.0.0.1:${info.port} · open /admin on the Vite server`);
});
