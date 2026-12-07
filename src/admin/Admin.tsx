import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { AdminJob, AdminOp, AdminState, Path } from '../../shared/admin.ts';
import { ago, Conflict, getJob, getState, sendOps, startJob, str } from './api.ts';
import { BoxesTab, SettingsTab, WantedTab } from './Other.tsx';
import { ItemList } from './Items.tsx';

export interface ListTarget {
  label: string;
  path: Path;
}

interface Ctx {
  state: AdminState;
  edit: (ops: AdminOp[]) => Promise<boolean>;
  /** Lists an item can be moved to. */
  targets: ListTarget[];
  search: string;
  locked: boolean;
}

const AdminCtx = createContext<Ctx | null>(null);
export const useAdmin = () => useContext(AdminCtx)!;

type Tab = 'sealed' | 'showcase' | 'boxes' | 'wanted' | 'settings';

export function Admin() {
  const [state, setState] = useState<AdminState | null>(null);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [tab, setTab] = useState<Tab>(() => (location.hash.slice(1) as Tab) || 'showcase');
  const [search, setSearch] = useState('');
  const [job, setJob] = useState<AdminJob | null>(null);
  const [logOpen, setLogOpen] = useState(false);
  const version = useRef('');
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const apply = useCallback((s: AdminState) => {
    version.current = s.version;
    setState(s);
    setJob(s.job);
  }, []);

  const refresh = useCallback(
    () =>
      getState()
        .then((s) => {
          apply(s);
          setError('');
        })
        .catch((e) => setError(`Can't reach the admin API (${e.message}). Is \`npm run dev\` running?`)),
    [apply],
  );

  useEffect(() => {
    refresh();
    const onFocus = () => refresh();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refresh]);

  useEffect(() => {
    history.replaceState(null, '', `#${tab}`);
  }, [tab]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  // Edits run one at a time, each against the version the last one returned.
  const edit = useCallback(
    (ops: AdminOp[]) => {
      const p = queue.current.then(async () => {
        try {
          apply(await sendOps(version.current, ops));
          return true;
        } catch (e) {
          if (e instanceof Conflict && e.state) apply(e.state);
          setToast((e as Error).message);
          return false;
        }
      });
      queue.current = p;
      return p;
    },
    [apply],
  );

  // Follow a running job's log.
  const running = job?.running ?? false;
  useEffect(() => {
    if (!running) return;
    const t = setInterval(async () => {
      const j = await getJob().catch(() => null);
      setJob(j);
      if (j && !j.running) refresh();
    }, 1000);
    return () => clearInterval(t);
  }, [running, refresh]);

  async function run(kind: AdminJob['kind']) {
    if (kind === 'deploy' && !confirm('Deploy to the live site? This syncs, builds the image, pushes it and updates the host.')) return;
    try {
      setJob(await startJob(kind));
      setLogOpen(true);
    } catch (e) {
      setToast((e as Error).message);
    }
  }

  if (!state) {
    return <main className="adm-empty">{error || 'Loading…'}</main>;
  }

  const inv = state.inventory;
  const boxes = inv.boxes ?? [];
  const targets: ListTarget[] = [
    { label: 'Sealed shelf', path: ['sealed'] },
    { label: 'Showcase', path: ['showcase'] },
    ...(inv.bulk ? [{ label: 'Hits box (bulk:)', path: ['bulk'] }] : []),
    ...boxes.map((b, i) => ({ label: `Box: ${str(b.name) || `Box ${i + 1}`}`, path: ['boxes', i, 'cards'] })),
  ];
  const needsSync = Date.parse(state.savedAt) > Date.parse(state.syncedAt || '0');
  const count = (l?: unknown[]) => l?.length ?? 0;
  const tabs: [Tab, string, number?][] = [
    ['sealed', 'Sealed', count(inv.sealed)],
    ['showcase', 'Showcase', count(inv.showcase)],
    ['boxes', 'Boxes', boxes.reduce((n, b) => n + count(b.cards), 0) + count(inv.bulk)],
    ['wanted', 'Buying', count(inv.wanted?.singles) + count(inv.wanted?.sealed)],
    ['settings', 'Settings'],
  ];

  return (
    <AdminCtx.Provider value={{ state, edit, targets, search: search.trim().toLowerCase(), locked: running && job?.kind !== 'commit' }}>
      <header className="adm-bar">
        <div className="adm-title">
          <h1>{str(inv.site?.name) || 'Card table'}</h1>
          <a href="/" target="_blank" rel="noreferrer">
            Preview site ↗
          </a>
        </div>
        <div className="adm-status">
          {needsSync ? (
            <span className="pill warn">Edits not synced yet · saved {ago(state.savedAt)}</span>
          ) : (
            <span className="pill ok">Synced {ago(state.syncedAt)}</span>
          )}
          {state.gitChanges > 0 && <span className="pill">{state.gitChanges} uncommitted</span>}
        </div>
        <div className="adm-actions">
          <button type="button" className={needsSync ? 'primary' : ''} disabled={running} onClick={() => run('sync')}>
            Sync
          </button>
          <button type="button" disabled={running} onClick={() => run('deploy')}>
            Deploy
          </button>
          <button type="button" disabled={running || state.gitChanges === 0} onClick={() => run('commit')}>
            Commit
          </button>
          {job && (
            <button type="button" className="ghost" onClick={() => setLogOpen((o) => !o)}>
              {job.running ? <span className="spin" aria-hidden /> : job.exitCode === 0 ? '✓' : '✗'} {job.kind} log
            </button>
          )}
        </div>
      </header>

      {job && logOpen && <JobLog job={job} onClose={() => setLogOpen(false)} />}

      <nav className="adm-tabs" role="tablist">
        {tabs.map(([id, label, n]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
            {label}
            {n != null && <span className="count">{n}</span>}
          </button>
        ))}
        {tab !== 'settings' && (
          <input
            className="adm-search"
            type="search"
            placeholder="Filter by name…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        )}
      </nav>

      <main className="adm-main">
        {tab === 'sealed' && <ItemList path={['sealed']} kind="sealed" />}
        {tab === 'showcase' && <ItemList path={['showcase']} kind="single" />}
        {tab === 'boxes' && <BoxesTab />}
        {tab === 'wanted' && <WantedTab />}
        {tab === 'settings' && <SettingsTab />}
      </main>

      {toast && (
        <div className="adm-toast" role="status" onClick={() => setToast('')}>
          {toast}
        </div>
      )}
    </AdminCtx.Provider>
  );
}

function JobLog({ job, onClose }: { job: AdminJob; onClose: () => void }) {
  const pre = useRef<HTMLPreElement>(null);
  useEffect(() => {
    const el = pre.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [job.log]);
  const status = job.running ? 'running…' : job.exitCode === 0 ? 'done' : `failed (exit ${job.exitCode})`;
  return (
    <section className={`adm-log ${job.running ? '' : job.exitCode === 0 ? 'ok' : 'bad'}`}>
      <header>
        <strong>
          {job.kind}: {status}
        </strong>
        {!job.running && job.kind === 'sync' && job.exitCode === 0 && (
          <a href="/" target="_blank" rel="noreferrer">
            Preview site ↗
          </a>
        )}
        <button type="button" className="ghost" onClick={onClose} aria-label="Close log">
          ✕
        </button>
      </header>
      <pre ref={pre}>{job.log}</pre>
    </section>
  );
}
