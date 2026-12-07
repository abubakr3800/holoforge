/**
 * The landing page: the projects you have, in one place. Two sections under each other:
 *   - Saved: on the server (shown when you are signed in), safe and open from any computer;
 *   - Pending save: only in this browser so far (everything, when you are signed out or the server is not reachable).
 * Each is a grid of cards (thumbnail, name, rooms, area, last edit) with per-project Open / Rename / Duplicate / Save to server /
 * Export / Delete. Search and sort apply to both. Nothing is ever moved or deleted without a successful save first.
 */
import { produce } from 'immer';
import { SCHEMA_ID, createEmptyPlan, type Plan } from '@holoforge/plan-kernel';
import { arrange, type Library, type ProjectMeta, type SortKey } from '../../projects/library';
import { drawThumbnail } from '../../projects/thumbnail';
import { buildDemo } from '../../demo';
import { getLang, t } from '../../i18n';
import type { Store } from '../../state/store';
import { h, icon } from '../../ui/dom';
import { confirmDialog, promptName } from '../../ui/modal';
import { toast } from '../../ui/toast';
import { ApiError } from '../../server/api';
import type { Session } from '../../server/session';

const LOGO_W = 76, LOGO_RATIO = 0.445;

export const isPlan = (x: unknown): x is Plan => {
  const p = x as Plan;
  return !!p && p.schema === SCHEMA_ID && Array.isArray(p.levels) && p.levels.length > 0 && typeof p.vertices === 'object' && typeof p.wallThickness === 'number';
};

/** "3 minutes ago" in the current language. */
export function timeAgo(then: number, now = Date.now()): string {
  const sec = Math.round((then - now) / 1000), abs = Math.abs(sec);
  if (abs < 45) return t('builder.landing.justNow');
  const rtf = new Intl.RelativeTimeFormat(getLang(), { numeric: 'auto' });
  const steps: [Intl.RelativeTimeFormatUnit, number][] = [['minute', 60], ['hour', 3600], ['day', 86400], ['week', 604800], ['month', 2592000], ['year', 31536000]];
  let unit: Intl.RelativeTimeFormatUnit = 'minute', size = 60;
  for (const [u, s] of steps) if (abs >= s) { unit = u; size = s; }
  return rtf.format(Math.round(sec / size), unit);
}

export type Source = 'local' | 'server';
export interface LandingOptions {
  sources: { local: Library; server: Library | null };
  persistent: boolean; store: Store;
  session: Session | null;
  open(source: Source, id: string): void;
  signIn(): Promise<void>;
  signOut(): Promise<void>;
}

export function mountLanding(root: HTMLElement, o: LandingOptions): { dispose(): void } {
  const { store } = o;
  let sort: SortKey = 'recent', query = '';
  let alive = true, busy = false;
  const count = h('span', { class: 'landing__count' });
  const savedBox = h('section', { class: 'landing__section', 'aria-labelledby': 'sec-saved' });
  const pendingBox = h('section', { class: 'landing__section', 'aria-labelledby': 'sec-pending' });
  const libraryOf = (s: Source): Library | null => o.sources[s];

  const download = (name: string, text: string) => { const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'application/json' })), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
  const base = (name: string) => name.replace(/[^\w؀-ۿ-]+/g, '_') || 'environment';

  const isNetwork = (e: unknown) => e instanceof ApiError && (e.code === 'network' || e.status >= 500);
  const guarded = async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    try { return await fn(); }
    catch (e) {
      if (e instanceof ApiError && e.status === 401) { toast(t('builder.account.sessionExpired'), 'error'); await o.signOut(); }
      else toast(e instanceof ApiError ? (e.code === 'network' ? t('builder.account.unreachable') : t('builder.account.serverError', { message: e.message })) : String(e), 'error');
      return undefined;
    }
  };

  /**
   * A new project goes to the server when you are signed in (it is saved at once). If the server cannot be reached it is kept in this
   * browser instead, as pending, so nothing you started is lost; you can save it to the server later.
   */
  const createAndOpen = async (name: string, plan?: Plan) => {
    const thumb = plan ? drawThumbnail(plan) : undefined;
    const server = o.sources.server;
    if (server) {
      try { const rec = await server.create(name, plan, thumb); o.open('server', rec.id); return; }
      catch (e) {
        if (e instanceof ApiError && e.status === 401) { toast(t('builder.account.sessionExpired'), 'error'); }
        else if (isNetwork(e)) toast(t('builder.landing.savedLocally'), 'info');
        else { toast(e instanceof ApiError ? t('builder.account.serverError', { message: e.message }) : String(e), 'error'); return; }
      }
    }
    const rec = await guarded(() => o.sources.local.create(name, plan, thumb));
    if (rec) o.open('local', rec.id);
  };

  const newProject = async () => { const name = await promptName(t('builder.landing.newTitle'), t('builder.landing.untitled'), t('builder.landing.create')); if (name) await createAndOpen(name); };
  const sample = async () => { await createAndOpen(t('builder.landing.sampleName'), produce(createEmptyPlan(), buildDemo)); };

  /**
   * Pending -> saved. The copy is made on the server FIRST; only when that succeeded is the browser copy removed, so a failure at any
   * point leaves the project exactly where it was. Returns true when it is now on the server.
   */
  const saveToServer = async (m: ProjectMeta, quiet = false): Promise<boolean> => {
    const server = o.sources.server, local = o.sources.local;
    if (!server) { await o.signIn(); return false; }
    const rec = await local.get(m.id);
    if (!rec) return false;
    try { await server.create(rec.name, rec.plan, rec.thumb); }
    catch (e) {
      if (e instanceof ApiError && e.status === 401) { toast(t('builder.account.sessionExpired'), 'error'); await o.signOut(); }
      else if (!quiet) toast(t('builder.landing.saveFailed', { name: rec.name }), 'error');
      return false;
    }
    await local.remove(m.id);
    if (!quiet) toast(t('builder.landing.savedToServer', { name: rec.name }));
    return true;
  };
  const saveAll = async (rows: ProjectMeta[]) => {
    if (busy) return; busy = true;
    let ok = 0;
    for (const m of rows) { if (await saveToServer(m, true)) ok++; else break; } // stop at the first failure: the rest stay pending
    busy = false;
    if (ok) toast(t('builder.landing.savedAll', { count: ok }));
    if (ok < rows.length && alive) toast(t('builder.landing.saveSomeFailed', { count: rows.length - ok }), 'error');
    await refresh();
  };

  const closeMenus = () => root.querySelectorAll<HTMLElement>('.menu').forEach((m) => { m.hidden = true; });
  const onDoc = (e: PointerEvent) => { if (!(e.target as HTMLElement).closest('.card__menu')) closeMenus(); };
  document.addEventListener('pointerdown', onDoc);

  const menuFor = (m: ProjectMeta, source: Source): HTMLElement => {
    const library = libraryOf(source)!;
    const menu = h('div', { class: 'menu', hidden: true });
    const item = (label: string, ico: string, fn: () => void | Promise<void>, danger = false) =>
      h('button', { class: 'menu__item' + (danger ? ' menu__item--danger' : ''), onclick: async (e: Event) => { e.stopPropagation(); menu.hidden = true; await fn(); } }, icon(ico), label);
    menu.append(
      item(t('builder.landing.rename'), 'draw', async () => { const n = await promptName(t('builder.landing.renameTitle'), m.name, t('builder.landing.save')); if (n) { await guarded(() => library.rename(m.id, n)); await refresh(); } }),
      item(t('builder.landing.duplicate'), 'attach', async () => { await guarded(() => library.duplicate(m.id, `${m.name} (${t('builder.landing.copySuffix')})`)); await refresh(); }),
      ...(source === 'local' ? [item(t('builder.landing.saveToServer'), 'upload', async () => { if (await saveToServer(m)) await refresh(); })] : []),
      item(t('builder.landing.export'), 'download', async () => { const rec = await guarded(() => library.get(m.id)); if (rec) download(`${base(rec.name)}.holoforge-env.json`, JSON.stringify(rec.plan, null, 2)); }),
      item(t('builder.landing.delete'), 'cut', async () => {
        const body = t(source === 'server' ? 'builder.landing.deleteBodyServer' : 'builder.landing.deleteBody', { name: m.name });
        if (await confirmDialog(t('builder.landing.deleteTitle'), body, t('builder.landing.delete'), true)) { await guarded(() => library.remove(m.id)); await refresh(); }
      }, true),
    );
    const btn = h('button', { class: 'icon-btn card__more', 'aria-label': t('builder.landing.more'), 'aria-haspopup': 'menu', onclick: (e: Event) => { e.stopPropagation(); const wasHidden = menu.hidden; closeMenus(); menu.hidden = !wasHidden; } }, '⋯');
    return h('div', { class: 'menu-wrap card__menu' }, btn, menu);
  };

  const card = (m: ProjectMeta, source: Source): HTMLElement => {
    const thumb = m.thumb ? h('img', { src: m.thumb, alt: '', loading: 'lazy' }) : h('div', { class: 'card__placeholder' }, icon('room'));
    const badge = h('span', { class: `badge badge--${source === 'server' ? 'saved' : 'pending'}` }, t(source === 'server' ? 'builder.landing.badgeSaved' : 'builder.landing.badgePending'));
    return h('article', { class: 'card', tabindex: '0', role: 'link', 'aria-label': m.name, onclick: () => o.open(source, m.id), onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') o.open(source, m.id); } },
      h('div', { class: 'card__thumb' }, thumb, badge),
      h('div', { class: 'card__body' },
        h('h3', { class: 'card__name', title: m.name }, m.name),
        h('p', { class: 'card__meta' }, [t('builder.landing.rooms', { count: m.rooms }), `${m.area.toFixed(m.area < 100 ? 1 : 0)} m²`, t('builder.landing.levels', { count: m.levels })].join(' · ')),
        h('p', { class: 'card__time' }, t('builder.landing.edited', { when: timeAgo(m.updatedAt) }))),
      menuFor(m, source));
  };
  const newCard = () => h('button', { class: 'card card--new', onclick: newProject }, icon('room'), h('span', { class: 'subhead' }, t('builder.landing.new')));
  const sectionHead = (id: string, title: string, n: number, extra?: HTMLElement) => h('div', { class: 'section-head' }, h('h2', { class: 'subhead', id }, title, ' ', h('span', { class: 'landing__count' }, String(n))), extra ?? '');

  /** Reads both lists, then draws both sections. A server that cannot be reached only affects its own section. */
  const refresh = async () => {
    const local = await o.sources.local.list('recent');
    let serverAll: ProjectMeta[] | null = null, serverDown = false;
    if (o.sources.server) {
      try { serverAll = await o.sources.server.list('recent'); }
      catch (e) {
        if (e instanceof ApiError && e.status === 401) { toast(t('builder.account.sessionExpired'), 'error'); await o.signOut(); return; }
        serverDown = true;
      }
    }
    if (!alive) return;
    const savedRows = arrange(serverAll ?? [], sort, query), pendingRows = arrange(local, sort, query);
    count.textContent = String((serverAll?.length ?? 0) + local.length);

    // --- Saved (server) ---
    savedBox.replaceChildren();
    if (!o.sources.server) {
      savedBox.append(sectionHead('sec-saved', t('builder.landing.savedTitle'), 0),
        h('div', { class: 'banner' }, h('span', {}, t('builder.landing.signInPrompt')), h('button', { class: 'btn btn--primary', onclick: () => void o.signIn() }, t('builder.account.signIn'))));
    } else if (serverDown) {
      savedBox.append(sectionHead('sec-saved', t('builder.landing.savedTitle'), 0),
        h('div', { class: 'banner' }, h('span', {}, t('builder.account.unreachable')), h('button', { class: 'btn', onclick: () => void refresh() }, t('builder.account.retry'))));
    } else {
      const grid = h('div', { class: 'cards' }, newCard());
      if (serverAll!.length === 0) grid.append(h('p', { class: 'hint' }, t('builder.account.serverEmpty')));
      else if (savedRows.length === 0) grid.append(h('p', { class: 'hint' }, t('builder.landing.noMatches')));
      for (const m of savedRows) grid.append(card(m, 'server'));
      savedBox.append(sectionHead('sec-saved', t('builder.landing.savedTitle'), serverAll!.length), grid);
    }

    // --- Pending save (this browser) ---
    pendingBox.replaceChildren();
    pendingBox.hidden = local.length === 0 && !!o.sources.server;
    if (!pendingBox.hidden) {
      const saveAllBtn = o.sources.server && local.length > 0 && !serverDown ? h('button', { class: 'btn', onclick: () => void saveAll(local) }, icon('upload'), t('builder.landing.saveAll')) : undefined;
      const grid = h('div', { class: 'cards' });
      if (!o.sources.server) grid.append(newCard());
      if (local.length === 0) grid.append(h('div', { class: 'empty empty--inline' }, h('h2', { class: 'headline' }, t('builder.landing.emptyTitle')), h('p', {}, t('builder.landing.emptyBody')), h('div', { class: 'btn-row' }, h('button', { class: 'btn', onclick: sample }, t('builder.landing.loadSample')))));
      else if (pendingRows.length === 0) grid.append(h('p', { class: 'hint' }, t('builder.landing.noMatches')));
      for (const m of pendingRows) grid.append(card(m, 'local'));
      pendingBox.append(sectionHead('sec-pending', t('builder.landing.pendingTitle'), local.length, saveAllBtn), h('p', { class: 'hint' }, t(o.persistent ? 'builder.landing.pendingHint' : 'builder.landing.storageMemory')), grid);
    }
  };

  const fileInput = h('input', { type: 'file', accept: 'application/json,.json', hidden: true, onchange: async (e: Event) => {
    const f = (e.target as HTMLInputElement).files?.[0]; if (!f) return;
    try { const plan = JSON.parse(await f.text()); if (!isPlan(plan)) throw new Error('schema'); await createAndOpen(f.name.replace(/\.holoforge-env\.json$|\.json$/i, '') || t('builder.landing.untitled'), plan); }
    catch { toast(t('builder.landing.importFailed'), 'error'); }
  } });
  const sortSel = h('select', { class: 'select', 'aria-label': t('builder.landing.sort'), onchange: (e: Event) => { sort = (e.target as HTMLSelectElement).value as SortKey; void refresh(); } },
    ...(['recent', 'name', 'created'] as const).map((k) => h('option', { value: k }, t(`builder.landing.sort${k[0].toUpperCase()}${k.slice(1)}`))));
  const search = h('input', { class: 'search', type: 'search', placeholder: t('builder.landing.search'), 'aria-label': t('builder.landing.search'), oninput: (e: Event) => { query = (e.target as HTMLInputElement).value; void refresh(); } });

  const { theme, lang } = store.state;
  const header = h('header', { class: 'topbar' },
    h('img', { class: 'logo', alt: 'Short Circuit', width: LOGO_W, height: Math.round(LOGO_W * LOGO_RATIO * 100) / 100, src: `https://shortcircuit.company/assets/img/${theme === 'dark' ? 'logo-dark' : 'logo'}.svg` }),
    h('span', { class: 'spacer' }),
    o.session
      ? h('div', { class: 'account' }, h('span', { class: 'account__who' }, t('builder.account.signedIn', { name: o.session.user.name, workspace: o.session.workspaceName ?? '' })), h('button', { class: 'btn', onclick: () => void o.signOut() }, t('builder.account.signOut')))
      : h('button', { class: 'btn', onclick: () => void o.signIn() }, t('builder.account.signIn')),
    h('button', { class: 'btn', onclick: () => store.set({ lang: lang === 'en' ? 'ar' : 'en' }), lang: lang === 'en' ? 'ar' : 'en' }, lang === 'en' ? 'العربية' : 'EN'),
    h('button', { class: 'icon-btn', title: t('builder.top.theme'), 'aria-label': t('builder.top.theme'), onclick: () => store.set({ theme: theme === 'dark' ? 'light' : 'dark' }) }, icon(theme === 'dark' ? 'sun' : 'moon')));

  const main = h('main', { class: 'landing' },
    h('div', { class: 'landing__head' },
      h('div', {}, h('h1', { class: 'headline' }, t('builder.landing.title'), ' ', count), h('p', { class: 'landing__sub' }, t('builder.landing.subtitle'))),
      h('div', { class: 'btn-row' }, h('button', { class: 'btn', onclick: () => fileInput.click() }, icon('upload'), t('builder.landing.import')), h('button', { class: 'btn btn--primary', onclick: newProject }, icon('room'), t('builder.landing.new')), fileInput)),
    h('div', { class: 'landing__tools' }, search, sortSel),
    savedBox, pendingBox);

  root.replaceChildren(h('div', { class: 'landing-page' }, header, main));
  void refresh();
  return { dispose() { alive = false; document.removeEventListener('pointerdown', onDoc); } };
}
