/**
 * Puts the pieces together. Two screens, chosen by the address (#/ = your projects, #/p/<id> = the editor).
 * The editor builds the layout, connects the plan canvas and panels to the store, keeps language/theme on <html>,
 * and saves the project to the library shortly after every change (and on Ctrl+S, and when you leave).
 */
import { buildDemo } from './demo';
import { Autosave, type ConflictInfo } from './projects/autosave';
import { Library, createLibrary } from './projects/library';
import { ApiError } from './server/api';
import { ServerBackend } from './server/serverBackend';
import { clientFor, loadSession, logout, saveSession, type Session } from './server/session';
import { signInDialog } from './ui/loginDialog';
import { choiceDialog } from './ui/modal';
import { timeAgo } from './views/landing/landing';
import { drawThumbnail } from './projects/thumbnail';
import { isPlan, mountLanding, type Source } from './views/landing/landing';
import { setLang, t, type Lang } from './i18n';
import { Store } from './state/store';
import { formatLength } from './units';
import { h } from './ui/dom';
import { toast } from './ui/toast';
import { statusbar, toolbar, topbar } from './ui/chrome';
import { emptyState, renderDrawer, renderInspector, type DrawerTab } from './ui/panels';
import { exportGlb } from './export/glb';
import { PlanView } from './views/plan2d/planView';
import { View3D } from './views/view3d/view3d';
import { WalkView } from './views/walk/walkView';
import type { View } from './views/plan2d/viewTransform';

const OLD_DRAFT = 'hf.env.draft'; // the single local draft of earlier steps; moved into the projects list once

interface EditorCtx { projectId: string; library: Library; revision: number; otherLibrary: Library | null; goBack(): void; open(source: Source, id: string): void; source: Source; onSessionExpired(): void }

function mountEditor(root: HTMLElement, store: Store, ctx: EditorCtx): { dispose(): Promise<void> } {
  /** Someone else saved this project after we opened it: the person decides whose version wins (nothing is overwritten silently). */
  const onConflict = async (info: ConflictInfo) => {
    const choice = await choiceDialog(t('builder.conflict.title'), t('builder.conflict.body', { name: store.state.name }) + (info.updatedAt ? ` (${timeAgo(info.updatedAt)})` : ''),
      [t('builder.conflict.saveCopy'), t('builder.conflict.keepMine'), t('builder.conflict.takeTheirs')]); // the safe choice is the highlighted one
    if (choice === 2) { const rec = await ctx.library.get(ctx.projectId); if (rec) { store.load(rec.plan, rec.name); autosave.adopt(rec.revision); planView?.fit(); } }
    else if (choice === 1) await autosave.keepMine(info.revision);
    else if (choice === 0) { const copy = await ctx.library.create(`${store.state.name} (${t('builder.landing.copySuffix')})`, store.state.plan, drawThumbnail(store.state.plan)); autosave.adopt(info.revision); ctx.open(ctx.source, copy.id); }
  };
  const autosave = new Autosave(ctx.library, ctx.projectId, () => ({ name: store.state.name, plan: store.state.plan }), (s) => { topBarRef?.setSave(s); if (s === 'error' && ctx.source === 'server') void checkSession(); }, (plan) => drawThumbnail(plan), 800, ctx.revision, (c) => void onConflict(c));
  /** After a failed save on the server: if the token was refused, say so instead of retrying forever. */
  const checkSession = async () => { try { await ctx.library.list(); } catch (e) { if (e instanceof ApiError && e.status === 401) ctx.onSessionExpired(); } };
  let topBarRef: ReturnType<typeof topbar> | undefined;

  let tab: DrawerTab = 'rooms', search = '';
  let view: View | undefined;
  let planView: PlanView | undefined;
  let view3d: View3D | undefined;
  let walkView: WalkView | undefined;
  let stops: (() => void)[] = [];

  const applyDocument = () => {
    const { lang, theme } = store.state;
    setLang(lang as Lang);
    const html = document.documentElement;
    html.lang = lang; html.dir = lang === 'ar' ? 'rtl' : 'ltr'; html.dataset.theme = theme;
    document.title = `${t('app.name')} — ${t('nav.environments')}`;
  };

  const fileBase = () => store.state.name.replace(/[^\w؀-ۿ-]+/g, '_') || 'environment';
  const download = (name: string, blob: Blob) => {
    const a = h('a', { href: URL.createObjectURL(blob), download: name });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const onKey = (e: KeyboardEvent) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    const k = e.key.toLowerCase();
    if (k === 's') { e.preventDefault(); void autosave.flush(); return; }
    if ((e.target as HTMLElement)?.closest('input, textarea, select')) return;
    if (k === 'z') { e.preventDefault(); e.shiftKey ? store.redo() : store.undo(); }
    else if (k === 'y') { e.preventDefault(); store.redo(); }
  };
  window.addEventListener('keydown', onKey);
  const onUnload = (e: BeforeUnloadEvent) => { if (autosave.state !== 'saved') { e.preventDefault(); e.returnValue = t('builder.project.leave'); } };
  window.addEventListener('beforeunload', onUnload);

  const mount = () => {
    stops.forEach((f) => f()); stops = [];
    if (planView) view = planView.getView();
    planView?.dispose(); view3d?.dispose(); walkView?.dispose(); planView = view3d = walkView = undefined;
    applyDocument();

    const canvasHost = h('main', { class: 'canvas-host' });
    const drawer = h('aside', { class: 'drawer' });
    const inspector = h('aside', { class: 'inspector' });
    const status = statusbar(store);
    const empty = emptyState(() => { store.edit(buildDemo); planView?.fit(); });
    const topBar = topbar(store, {
      fit: () => (planView ?? view3d)?.fit(),
      exportGlb: async () => {
        try { const blob = await exportGlb(store.state.plan, store.state.name); download(`${fileBase()}.glb`, blob); }
        catch { toast(t('builder.export.glbFailed'), 'error'); }
      },
      exportJson: () => download(`${fileBase()}.holoforge-env.json`, new Blob([JSON.stringify(store.state.plan, null, 2)], { type: 'application/json' })),
      importJson: async (file) => {
        try { const plan = JSON.parse(await file.text()); if (!isPlan(plan)) throw new Error('schema'); store.load(plan); autosave.touch(); planView?.fit(); }
        catch { toast(t('builder.export.failed'), 'error'); }
      },
      back: ctx.goBack,
      save: () => void autosave.flush(),
    });
    topBarRef = topBar; topBar.setSave(autosave.state);
    const tools = toolbar(store);
    root.replaceChildren(h('div', { class: 'app' }, topBar.el, tools.el, drawer, canvasHost, inspector, status.el));
    canvasHost.append(empty);

    const mountCanvas = () => {
      if (planView) view = planView.getView();
      planView?.dispose(); view3d?.dispose(); walkView?.dispose(); planView = view3d = walkView = undefined;
      const onFrame = (ms: number, calls: number, scale?: number) => {
        status.frame.textContent = `${scale ? t('builder.status.scale', { px: Math.round(scale) }) + ' · ' : ''}${t('builder.status.frame', { ms: ms.toFixed(1), calls })}`;
      };
      if (store.state.mode === 'walk') {
        walkView = new WalkView(canvasHost, store, { onFrame, onInfo: (text) => { status.cursor.textContent = text; } });
      } else if (store.state.mode === 'view3d') {
        status.cursor.textContent = '';
        view3d = new View3D(canvasHost, store, { onFrame });
      } else {
        planView = new PlanView(canvasHost, store, {
          onCursor: (x, z) => { status.cursor.textContent = t('builder.status.cursor', { x: formatLength(x, store.state.unit), z: formatLength(z, store.state.unit) }) + ` ${store.state.unit}`; },
          onFrame,
        }, view);
      }
      empty.hidden = true;
    };
    mountCanvas();

    const refresh = () => {
      renderInspector(inspector, store);
      renderDrawer(drawer, store, tab, search, (k) => { tab = k; refresh(); }, (s) => { search = s; refreshDrawer(); });
      const level = store.state.plan.levels.find((l) => l.id === store.state.levelId);
      empty.hidden = (level?.rooms.length ?? 0) > 0 || store.state.tool !== 'select' || store.state.mode !== 'plan';
    };
    const refreshDrawer = () => {
      renderDrawer(drawer, store, tab, search, (k) => { tab = k; refresh(); }, (s) => { search = s; refreshDrawer(); });
      const box = drawer.querySelector<HTMLInputElement>('input.search');
      if (box) { box.focus(); box.setSelectionRange(search.length, search.length); }
    };
    refresh();
    stops.push(store.subscribe((_s, changed) => {
      if (changed.has('lang') || changed.has('theme')) { mount(); return; }
      if (changed.has('mode')) { mountCanvas(); tools.sync(); topBar.sync(); refresh(); return; }
      if (changed.has('tool')) { tools.sync(); refresh(); }
      if (changed.has('undoCount') || changed.has('redoCount')) topBar.sync();
      if (changed.has('plan') || changed.has('selection') || changed.has('unit') || changed.has('levelId')) refresh();
    }));
  };

  const stopSave = store.subscribe((_s, changed) => { if (changed.has('plan') || changed.has('name')) autosave.touch(); });

  mount();
  return {
    /** Saves anything unsaved, then removes the editor. */
    async dispose() {
      stopSave(); window.removeEventListener('keydown', onKey); window.removeEventListener('beforeunload', onUnload);
      await autosave.flush(); autosave.dispose();
      stops.forEach((f) => f()); stops = [];
      planView?.dispose(); view3d?.dispose(); walkView?.dispose(); planView = view3d = walkView = undefined;
    },
  };
}

/** Starts the app: your projects page, or a project's editor, depending on the address. */
export function start(root: HTMLElement): void {
  const store = new Store();
  const { library: local, persistent } = createLibrary();
  let session: Session | null = loadSession();
  const serverLibrary = (): Library | null => (session?.workspaceId ? new Library(new ServerBackend(clientFor(session), session.workspaceId)) : null);
  let server = serverLibrary();
  let current: { dispose(): void | Promise<void> } | null = null;
  let token = 0;

  const applyDocument = () => {
    const { lang, theme } = store.state;
    setLang(lang as Lang);
    const html = document.documentElement;
    html.lang = lang; html.dir = lang === 'ar' ? 'rtl' : 'ltr'; html.dataset.theme = theme;
    document.title = `${t('app.name')} — ${t('nav.environments')}`;
  };
  const go = (hash: string) => { if (location.hash === hash) void route(); else location.hash = hash; };
  const libraryOf = (source: Source): Library | null => (source === 'server' ? server : local);

  const setSession = (s: Session | null) => { session = s; saveSession(s); server = serverLibrary(); };
  const signIn = async () => {
    const s = await signInDialog();
    if (!s) return;
    setSession(s);
    go('#/');
  };
  const signOut = async () => { if (session) await logout(session).catch(() => undefined); setSession(null); go('#/'); };

  /** The earlier single draft (before projects existed) becomes a project, once. */
  const migrateOldDraft = async () => {
    try {
      const raw = localStorage.getItem(OLD_DRAFT);
      if (!raw) return;
      const d = JSON.parse(raw);
      if (isPlan(d.plan) && (await local.list()).length === 0) await local.create(String(d.name || t('builder.landing.untitled')), d.plan, drawThumbnail(d.plan));
      localStorage.removeItem(OLD_DRAFT);
    } catch { /* a bad draft is ignored */ }
  };

  const route = async () => {
    const my = ++token;
    await current?.dispose(); current = null;
    applyDocument();
    const m = /^#\/p\/(?:(local|server)\/)?([\w-]+)$/.exec(location.hash);
    if (m) {
      const source = (m[1] ?? 'local') as Source;
      const library = libraryOf(source);
      if (!library) { go('#/'); return; }
      let record;
      try { record = await library.get(m[2]); } catch { toast(t('builder.account.unreachable'), 'error'); go('#/'); return; }
      if (my !== token) return;
      if (!record) { go('#/'); return; }
      store.load(record.plan, record.name);
      current = mountEditor(root, store, {
        projectId: record.id, library, revision: record.revision, source, otherLibrary: libraryOf(source === 'server' ? 'local' : 'server'),
        goBack: () => go('#/'), open: (src, id) => go(`#/p/${src}/${id}`),
        onSessionExpired: () => { toast(t('builder.account.sessionExpired'), 'error'); setSession(null); go('#/'); },
      });
    } else {
      await migrateOldDraft();
      if (my !== token) return;
      const landing = mountLanding(root, { sources: { local, server }, persistent, store, session, open: (source, id) => go(`#/p/${source}/${id}`), signIn, signOut });
      const stop = store.subscribe((_s, c) => { if (c.has('lang') || c.has('theme')) void route(); });
      current = { dispose: () => { stop(); landing.dispose(); } };
    }
  };

  window.addEventListener('hashchange', () => void route());
  void route();
}
