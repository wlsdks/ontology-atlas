import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { AccountFields, draftOf, NEW_DRAFT, personKey, signInKey, typedOf, useKeptGitAccounts, type AccountDraft } from '@/features/git-accounts';
import { useFailureLookup } from '@/shared/lib/failures/use-failure-sentence';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { removeGitAccount, saveGitAccount, type AccountAnswer, type GitAccountRow } from '@/shared/lib/git/accounts';
import { Button } from '@/shared/ui';

const QUIET = 'text-body text-[color:var(--color-text-secondary)]';
const ROW = 'flex min-h-16 items-center gap-3 px-4 py-2.5';

/** What stands open: the form of an account or a new one, or the question before one is taken off. */
type Open = { kind: 'form'; draft: AccountDraft } | { kind: 'removal'; id: string };

/** The Git accounts of this computer. Nothing done here changes a repository. */
export function GitAccountsPane() {
  const t = useTranslations('atlasGit.account');
  const lookup = useFailureLookup();
  const { kept, failure } = useKeptGitAccounts();
  const [open, setOpen] = useState<Open | null>(null);
  const [said, setSaid] = useState<{ isBad: boolean; words: string } | null>(null);
  const [isPressed, setPressed] = useState(false);
  const intent = useFocusIntent();
  const filled = { name: kept?.defaultAccount?.name ?? null, host: null };
  const show = (next: Open | null) => {
    setSaid(null);
    setOpen(next);
    intent.focus(() => document.querySelector<HTMLElement>(next === null ? '[data-testid="git-accounts-add"]' : next.kind === 'form' ? '[data-testid="git-account-email"]' : '[data-testid="git-accounts-keep"]'));
  };
  const press = async (run: () => Promise<AccountAnswer<unknown>>, done: string) => {
    if (isPressed) return;
    setPressed(true);
    const answer = await run();
    setPressed(false);
    if (answer.kind === 'done') show(null);
    setSaid(answer.kind === 'done' ? { isBad: false, words: done } : { isBad: true, words: (answer.kind === 'failed' ? lookup(answer.code) : undefined) ?? t('unknown') });
  };
  const draft = open?.kind === 'form' ? open.draft : null;
  const typed = draft === null ? null : typedOf(draft, filled);
  const save = () => {
    if (typed !== null) void press(() => saveGitAccount(typed), t(typed.id === null ? 'added' : 'saved', { label: typed.label }));
  };
  const form = draft === null ? null : (
    <div
      data-testid="git-accounts-form"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        show(null);
      }}
      className="grid max-w-[30rem] gap-3"
    >
      <AccountFields draft={draft} filled={filled} asksAddress={false} onWrite={(next) => setOpen({ kind: 'form', draft: next })} onEnter={save} />
      {draft.id === null ? null : <p className={QUIET}>{t('editKeeps')}</p>}
      <div className="flex items-center gap-2">
        <Button size="sm" variant="primary" waiting={typed === null || isPressed} data-testid="git-accounts-save" onClick={save}>{t('save')}</Button>
        <Button size="sm" variant="outline" onClick={() => show(null)}>{t('cancel')}</Button>
      </div>
    </div>
  );
  const personLine = (words: string) => <span className={`block [overflow-wrap:anywhere] ${QUIET}`}>{words}</span>;
  const labelled = (label: string) => <span className="block text-body font-[var(--font-weight-emphasis)] [overflow-wrap:anywhere] text-[color:var(--color-text-primary)]">{label}</span>;
  const accountRow = (account: GitAccountRow) => {
    const { id, label, signsIn } = account;
    if (draft?.id === id) return <li key={id} className="p-4">{form}</li>;
    const isLeaving = open?.kind === 'removal' && open.id === id;
    return (
      <li key={id} data-testid="git-accounts-row" className={ROW}>
        <span className="min-w-0 flex-1">
          {labelled(label)}
          {isLeaving ? <span className={`block ${QUIET}`}>{t('removeSure')}</span> : personLine(t(personKey(account), { name: account.name, email: account.email }))}
          {!isLeaving && signsIn.kind === 'key' ? (
            <span className={`block [overflow-wrap:anywhere] ${signsIn.file === 'usable' ? 'font-mono text-label text-[color:var(--color-text-tertiary)]' : 'text-body text-[color:var(--color-status-warning)]'}`}>{signsIn.file === 'usable' ? signsIn.path : t(signsIn.file === 'gone' ? 'keyGone' : 'keyOpen', { label, path: signsIn.path })}</span>
          ) : null}
        </span>
        {isLeaving ? (
          <span className="flex shrink-0 items-center gap-2">
            <Button size="sm" variant="danger" waiting={isPressed} data-confirm-step data-testid="git-accounts-remove-sure" onClick={() => void press(() => removeGitAccount(id), t('removed', { label }))}>{t('remove')}</Button>
            <Button size="sm" variant="outline" data-testid="git-accounts-keep" onClick={() => show(null)}>{t('cancel')}</Button>
          </span>
        ) : (
          <span className="flex shrink-0 items-center gap-2">
            <span className={`mr-2 ${QUIET}`}>{t(signInKey(signsIn.kind))}</span>
            <Button size="sm" variant="outline" aria-label={t('editOf', { label })} data-testid="git-accounts-edit" onClick={() => show({ kind: 'form', draft: draftOf(account) })}>{t('editFilled')}</Button>
            <Button size="sm" variant="outline" aria-label={t('removeOf', { label })} data-testid="git-accounts-remove" onClick={() => show({ kind: 'removal', id })}>{t('remove')}</Button>
          </span>
        )}
      </li>
    );
  };
  return (
    <div data-testid="app-settings-git-accounts" className="grid min-w-0 gap-3.5">
      {failure === null ? null : <p role="alert" className="text-body text-[color:var(--color-status-warning)]">{lookup(failure) ?? t('listFailed')}</p>}
      <ul data-setting-id="git-accounts" tabIndex={-1} className="divide-y divide-[color:var(--color-divider)] overflow-hidden rounded-card bg-[color:var(--color-overlay-1)] focus:outline-hidden">
        {kept === null ? null : (
          <li data-testid="git-accounts-default" className={ROW}>
            <span className="min-w-0 flex-1">
              {labelled(t('default'))}
              {kept.defaultAccount === null ? <span className={`block ${QUIET}`}>{t('defaultNone')}</span> : personLine(t('person', { name: kept.defaultAccount.name, email: kept.defaultAccount.email }))}
            </span>
            <span className={`flex shrink-0 gap-5 ${QUIET}`}>
              <span>{t('wayDefault')}</span>
              {kept.defaultAccount === null ? null : <span title={kept.defaultAccount.file}>{t('fromGit')}</span>}
            </span>
          </li>
        )}
        {kept?.accounts.map(accountRow)}
      </ul>
      {draft !== null && draft.id === null ? form : (
        <div>
          <Button size="sm" variant="outline" data-testid="git-accounts-add" onClick={() => show({ kind: 'form', draft: NEW_DRAFT })}>
            <Plus size={14} aria-hidden />
            {t('add')}
          </Button>
        </div>
      )}
      {said === null ? null : <p role={said.isBad ? 'alert' : 'status'} data-testid="git-accounts-said" className={`text-body ${said.isBad ? 'text-[color:var(--color-status-warning)]' : 'text-[color:var(--color-text-secondary)]'}`}>{said.words}</p>}
    </div>
  );
}
