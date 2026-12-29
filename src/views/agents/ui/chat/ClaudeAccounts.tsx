import type { ComponentProps } from 'react';
import { useTranslations } from 'use-intl';

import { useAccountWords, type AccountState, type AgentAccounts } from '@/features/agent-accounts';
import { useRovingRadioGroup } from '@/shared/lib/keyboard/use-roving-radio-group';
import { displayFolderPath } from '@/shared/lib/vault-folder/display-folder-path';
import { Button } from '@/shared/ui';

import { useKeptRowFocus } from '../../lib/use-kept-row-focus';
import { AccountRow, RenameField, type RowSays } from './AccountRow';
import { Asking, Code } from './detail-parts';
import { RowMenu } from './RowMenu';

/** The figures belong to the account they were read of, so they go where another one, or none, is signed in now. */
function figuresOf(account: AccountState, keyOfAll: string | null) {
  const { signIn, usage } = account;
  if (usage?.is !== 'figures' || ['signedOut', 'switched', 'folderGone', 'shellDecides'].includes(signIn.is)) return null;
  return signIn.is === 'key' && keyOfAll === null ? null : usage;
}

/** With the one that just left still in its place, so nothing moves under the pointer. */
export function shownAccounts(shown: AgentAccounts | null): readonly AccountState[] {
  if (shown?.list.is !== 'read') return [];
  const { list: { accounts }, takenOff } = shown;
  return takenOff && !accounts.some(({ id }) => id === takenOff.account.id) ? accounts.toSpliced(takenOff.at, 0, takenOff.account) : accounts;
}

/** Where a person types what an account is called. The terminal's own one goes back to its plain name at an empty one, or at that name itself. */
function NameField({ accounts, account, onDone }: { accounts: AgentAccounts; account: AccountState; onDone: () => void }) {
  const t = useTranslations('agents.accounts');
  const { nameOf } = useAccountWords(accounts.nowMs);
  return (
    <RenameField
      label={t('rename')}
      name={nameOf(account)}
      onDone={(typed) => {
        onDone();
        if (typed === null) return;
        const name = account.isComputer && typed.trim() === t('computer') ? '' : typed.trim();
        if (name !== (account.name ?? '')) accounts.rename(account.id, name);
      }}
    />
  );
}

/** What an account says of itself. */
function useAccountFacts(accounts: AgentAccounts) {
  const t = useTranslations('agents.accounts');
  const tChat = useTranslations('agents.chat');
  const words = useAccountWords(accounts.nowMs);
  const { accounts: listed, keyOfAll } = accounts.list.is === 'read' ? accounts.list : { accounts: [], keyOfAll: null };
  const busyWith = (account: AccountState, act: 'accept' | 'repick') => accounts.busy?.act === act && accounts.busy.id === account.id;

  /** What takes the figures' place, for a state that says more than the account's own column holds. */
  const saysOf = (account: AccountState, note: string | null): RowSays | null => {
    const { signIn } = account;
    switch (signIn.is) {
      case 'signedOut':
        return account.isComputer
          ? { needs: t('signedOut'), text: <span data-testid="agents-sign-in-hint">{tChat('signInThenBack')}</span>, command: 'claude' }
          : {
              needs: t('signedOut'),
              text: t.rich('signInEnded', { command: () => <Code>/login</Code> }),
              press: <Button variant="fill" size="sm" data-testid="agents-account-ask-again" onClick={() => accounts.askAgain(account.id)}>{t('askAgain')}</Button>,
            };
      case 'switched':
        return {
          needs: t('signInChanged'),
          text: note,
          press: <Button variant="fill" size="sm" data-testid="agents-account-accept" busy={busyWith(account, 'accept')} onClick={() => accounts.accept(account.id)}>{t('accept')}</Button>,
        };
      case 'folderGone':
        return {
          needs: t('folderGone'),
          text: account.folder === null ? null : <Code>{displayFolderPath(account.folder)}</Code>,
          press: <Button variant="fill" size="sm" data-testid="agents-account-repick" busy={busyWith(account, 'repick')} onClick={() => accounts.repick(account.id, t('add.chooseFolder'))}>{t('repick')}</Button>,
        };
      case 'shellDecides':
        return { text: t('shellNoUsage') };
      case 'key':
        return keyOfAll === null ? { text: note } : null;
      case 'noProgram':
      case 'noShell':
      case 'asking':
      case 'tooOld':
        // A sentence too long for the column stands across the figures while there are none.
        return note !== null && figuresOf(account, keyOfAll) === null ? { text: note } : null;
      default:
        return null;
    }
  };

  return (account: AccountState) => {
    const { signIn } = account;
    const said = words.signIn(signIn, account, 'claude');
    const says = saysOf(account, said.note);
    const usage = figuresOf(account, keyOfAll);
    const isGone = signIn.is === 'folderGone';
    // One key for all is said above the rows, and a state that waits for the person in the figures' place: each says whose it is instead.
    const isSaidElsewhere = signIn.is === 'signedOut' || isGone || (signIn.is === 'key' && keyOfAll !== null);
    return {
      isGone,
      name: words.nameOf(account),
      mark: words.markOf(account),
      signedIn: signIn.is === 'signedIn' ? tChat('signedIn') : null,
      // Without an address of its own the word beside the name says it all.
      address: isSaidElsewhere ? account.address : signIn.is === 'signedIn' ? signIn.address : said.text,
      checking: accounts.checking.has(account.id) && said.text !== t('checking') ? t('checking') : null,
      // Not a second time where it stands in the figures' place.
      note: says === null && !isSaidElsewhere ? said.note : null,
      figures: says === null && usage ? { shown: usage, words: words.figures(usage) } : null,
      says,
      noFigures: account.usage && account.usage.is !== 'figures' ? words.noFigures(account.usage, listed.length === 1) : null,
      refused: accounts.refusal?.id === account.id ? words.refusal(accounts.refusal.why, listed, 'Claude') : null,
      checkItem: isGone ? [] : [{ label: t('checkSignIn'), testId: 'agents-account-check', onChoose: () => accounts.askAgain(account.id) }],
    };
  };
}

/** The accounts Claude Code can open new tasks with, a row each, and with more than one the choice between them. */
export function ClaudeAccounts({ accounts, naming, onName, choiceId, removals, isRemoving }: {
  accounts: AgentAccounts;
  /** The account whose name is typed. */
  naming: string | null;
  onName: (id: string | null) => void;
  /** Of the words over the rows that say what the choice is. */
  choiceId: string;
  /** What the menu of the only account ends with. */
  removals: ComponentProps<typeof RowMenu>['items'];
  isRemoving: boolean;
}) {
  const t = useTranslations('agents.accounts');
  const tAgents = useTranslations('agents');
  const words = useAccountWords(accounts.nowMs);
  const factsOf = useAccountFacts(accounts);
  const keptFocus = useKeptRowFocus<HTMLDivElement>('data-account');
  const rows = shownAccounts(accounts);
  const { list, takenOff } = accounts;
  const choosable = list.is === 'read' ? list.accounts.filter((account) => account.canOpenNewTasks).map((account) => account.id) : [];
  const radios = useRovingRadioGroup({
    value: rows.find((account) => account.opensNewTasks)?.id ?? '',
    values: choosable,
    onChange: accounts.choose,
    busy: accounts.busy !== null,
  });
  // As high as the row that takes its place.
  if (list.is === 'reading') return <div className="flex min-h-19 items-center border-t border-[color:var(--color-border-soft)] text-body leading-body text-[color:var(--color-text-tertiary)]"><Asking>{tAgents('board.chat.checking')}</Asking></div>;
  if (list.is === 'lost') {
    const damaged = list.why.is === 'listLost' && list.why.why === 'damaged';
    return (
      <p role="alert" data-testid="agents-accounts-lost" className="border-t border-[color:var(--color-border-soft)] py-4 text-body leading-body break-keep text-[color:var(--color-text-primary)]">
        {damaged ? <>{t('refused.listUnreadable')} <span className="text-[color:var(--color-text-secondary)]">{t('addAgain')}</span></> : words.refusal(list.why, [], 'Claude')}
      </p>
    );
  }
  const { keyOfAll } = list;
  const many = rows.length > 1;
  const facts = new Map(rows.map((account) => [account.id, factsOf(account)]));
  const hasTimeLine = [...facts.values()].some(({ figures }) => figures?.shown.limits.some(({ passed }) => passed !== null));

  const rowOf = (account: AccountState) => {
    const { isGone, name, mark, signedIn, address, checking, note, figures, says, noFigures, refused, checkItem } = facts.get(account.id)!;
    if (takenOff?.account.id === account.id && !list.accounts.includes(account)) {
      return (
        <AccountRow
          key={account.id}
          id={account.id}
          radio="gone"
          name={name}
          refused={refused}
          says={{
            text: <span role="status">{t('takenOff')}</span>,
            press: <Button variant="fill" size="sm" data-testid="agents-account-put-back" busy={accounts.busy?.act === 'putBack'} onClick={accounts.putBack}>{t('putBack')}</Button>,
          }}
        />
      );
    }
    const usedIn = account.usedIn.length > 1 ? t('usedInMany', { count: account.usedIn.length }) : account.usedIn.length === 1 ? t('usedIn', { project: account.usedIn[0]!.split('/').findLast(Boolean) ?? '' }) : null;
    return (
      <AccountRow
        key={account.id}
        id={account.id}
        refused={refused}
        chosen={many && account.opensNewTasks}
        radio={!many ? undefined : isGone ? 'off' : account.canOpenNewTasks && naming !== account.id ? radios.itemProps(choosable.indexOf(account.id)) : naming === account.id ? 'still' : 'off'}
        name={naming === account.id ? <NameField accounts={accounts} account={account} onDone={() => onName(null)} /> : name}
        // One named by its address keeps one line while that is typed over.
        address={address === name ? null : address}
        mark={mark}
        signedIn={signedIn}
        checking={checking}
        note={note ?? usedIn}
        figures={figures}
        says={says ?? (noFigures === null ? null : { text: noFigures })}
        menu={
          <RowMenu
            label={t('menu', { name })}
            testId="agents-account-menu"
            disabled={isRemoving}
            items={[
              ...checkItem,
              { label: t('rename'), testId: 'agents-account-rename', onChoose: () => onName(account.id) },
              ...(account.isComputer
                ? []
                : [
                    ...(isGone ? [] : [{ label: t('showFolder'), testId: 'agents-account-show-folder', onChoose: () => accounts.showFolder(account.id) }]),
                    { label: t('takeOff'), testId: 'agents-account-take-off', apart: true, onChoose: () => accounts.takeOff(account.id) },
                  ]),
              ...(many ? [] : removals.map((removal, index) => ({ ...removal, apart: index === 0 }))),
            ]}
          />
        }
      />
    );
  };

  return (
    <>
      {keyOfAll === null ? null : (
        <p data-testid="agents-key-of-all" className="pb-3 text-body leading-body text-[color:var(--color-text-primary)]">
          {t.rich('keyForAll', { key: () => <span className="font-mono text-label">{keyOfAll}</span> })}
        </p>
      )}
      <div {...keptFocus} {...(many ? { ...radios.groupProps, 'aria-labelledby': choiceId } : null)}>
        {rows.map(rowOf)}
      </div>
      {hasTimeLine ? <p data-testid="agents-time-line" className="border-t border-[color:var(--color-border-soft)] pt-2.5 pb-2 text-body leading-body break-keep text-[color:var(--color-text-tertiary)]">{t('timeLine')}</p> : null}
    </>
  );
}
