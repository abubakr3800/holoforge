/** The sign-in dialog: email, password, and (when the account has several) the workspace. The server is the site you are on. Resolves with a Session or null. */
import { ApiError } from '../server/api';
import { defaultApiUrl, login, type Session, type Workspace } from '../server/session';
import { t } from '../i18n';
import { h } from './dom';
import { openDialog } from './modal';
import { selectField } from './fields';

const field = (label: string, input: HTMLElement) => h('label', { class: 'field' }, h('span', { class: 'field__label' }, label), h('span', { class: 'field__box' }, input));

export function signInDialog(fetcher?: typeof fetch): Promise<Session | null> {
  return openDialog<Session | null>((close) => {
    const email = h('input', { type: 'email', autocomplete: 'username', dir: 'ltr' });
    const pass = h('input', { type: 'password', autocomplete: 'current-password', dir: 'ltr' });
    const msg = h('p', { class: 'field__msg', role: 'alert' });
    const choose = h('div', { hidden: true });
    const go = h('button', { class: 'btn btn--primary' }, t('builder.account.signIn'));
    let pending: { session: Session; workspaces: Workspace[] } | null = null;
    let action: () => void | Promise<void> = () => undefined;

    const submit = async () => {
      msg.textContent = ''; go.setAttribute('disabled', '');
      try {
        if (!pending) pending = await login(defaultApiUrl(), email.value.trim(), pass.value, fetcher);
        if (pending.workspaces.length === 0) { msg.textContent = t('builder.account.noWorkspace'); pending = null; return; }
        if (pending.session.workspaceId === null) {
          // several workspaces: ask which one, then finish
          choose.hidden = false; go.removeAttribute('disabled');
          choose.replaceChildren(selectField(t('builder.account.chooseWorkspace'), pending.workspaces.map((w) => [w.id, w.name] as const), pending.workspaces[0].id, (v) => { pending!.session.workspaceId = v; pending!.session.workspaceName = pending!.workspaces.find((w) => w.id === v)?.name; }));
          pending.session.workspaceId = pending.workspaces[0].id; pending.session.workspaceName = pending.workspaces[0].name;
          action = () => close(pending!.session);
          return;
        }
        close(pending.session);
      } catch (e) {
        pending = null;
        msg.textContent = e instanceof ApiError ? (e.code === 'bad_credentials' ? t('builder.account.badCredentials') : e.code === 'network' ? t('builder.account.unreachable') : e.status === 429 ? t('builder.account.throttled') : t('builder.account.serverError', { message: e.message })) : String(e);
      } finally { go.removeAttribute('disabled'); }
    };
    action = submit;
    go.addEventListener('click', () => void action());
    for (const i of [email, pass]) i.addEventListener('keydown', (e) => { if ((e as KeyboardEvent).key === 'Enter') { e.preventDefault(); void action(); } });
    queueMicrotask(() => email.focus());
    return [h('h2', { class: 'subhead' }, t('builder.account.signInTitle')), h('p', { class: 'hint' }, t('builder.account.signInNote')),
      field(t('builder.account.email'), email), field(t('builder.account.password'), pass), choose, msg,
      h('div', { class: 'btn-row modal__actions' }, h('button', { class: 'btn', onclick: () => close(null) }, t('builder.landing.cancel')), go)];
  }, null);
}
