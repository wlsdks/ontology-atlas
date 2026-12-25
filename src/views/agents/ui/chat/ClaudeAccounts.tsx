import { useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { useAccountWords, type AccountState, type AgentAccounts } from '@/features/agent-accounts';
import { useRovingRadioGroup } from '@/shared/lib/keyboard/use-roving-radio-group';
import { displayFolderPath } from '@/shared/lib/vault-folder/display-folder-path';
import { TextPress } from '@/shared/ui/controls/text-press';

import { useKeptRowFocus } from '../../lib/use-kept-row-focus';
import { AccountRow, RenameField } from './AccountRow';
import { Code, PlateRow, type PlateHeight } from './plate';
import { RowMenu } from './RowMenu';

/** From here on the rows stand closer, so the chat below them stays on the screen. */
const MANY = 5;

/** The figures belong to the account they were read of, so they go where another one, or none, is signed in now. */
function figuresOf(account: AccountState, keyOfAll: string | null) {
  const { signIn, usage } = account;
  if (usage?.is !== 'figures' || ['signedOut', 'switched', 'folderGone', 'shellDecides'].includes(signIn.is)) return null;
  return signIn.is === 'key' && keyOfAll === null ? null : usage;
}

/** With the one that just left still in its place, so nothing moves under the pointer. */
export function shownAccounts({ list, takenOff }: AgentAccounts): { rows: AccountState[]; figures: boolean; height: PlateHeight } {
  const { accounts, keyOfAll } = list.is === 'read' ? list : { accounts: [], keyOfAll: null };
  const rows = takenOff && !accounts.some(({ id }) => id === takenOff.account.id) ? accounts.toSpliced(takenOff.at, 0, takenOff.account) : accounts;
  const figures = rows.some((account) => figuresOf(account, keyOfAll) !== null);
  return { rows, figures, height: rows.length >= MANY ? 'dense' : figures ? 'tall' : 'short' };
}

/** The accounts Claude Code can open new tasks with, a row each, and with more than one the choice between them. */
export function ClaudeAccounts({ accounts, headsId }: { accounts: AgentAccounts; headsId: string }) {
  const t = useTranslations('agents.accounts');
  const words = useAccountWords(accounts.nowMs);
  const keptFocus = useKeptRowFocus<HTMLDivElement>('data-account');
  const [renaming, setRenaming] = useState<string | null>(null);
  const { rows, height } = shownAccounts(accounts);
  const { list, takenOff } = accounts;
  const choosable = list.is === 'read' ? list.accounts.filter((account) => account.canOpenNewTasks).map((account) => account.id) : [];
  const radios = useRovingRadioGroup({
    value: rows.find((account) => account.opensNewTasks)?.id ?? '',
    values: choosable,
    onChange: accounts.choose,
    busy: accounts.busy !== null,
  });
  if (list.is === 'reading') return <PlateRow first height="tall" data-testid="agents-accounts-reading">{null}</PlateRow>;
  if (list.is === 'lost') {
    const damaged = list.why.is === 'listLost' && list.why.why === 'damaged';
    return (
      <PlateRow first height="short" data-testid="agents-accounts-lost">
        <p role="alert" className="col-span-full break-keep text-body leading-body text-[color:var(--color-text-primary)]">
          {damaged ? <>{t('refused.listUnreadable')} <span className="text-[color:var(--color-text-secondary)]">{t('addAgain')}</span></> : words.refusal(list.why, [], 'Claude')}
        </p>
      </PlateRow>
    );
  }
  const { keyOfAll } = list;
  const many = rows.length > 1;
  const busyWith = (account: AccountState, act: 'accept' | 'repick') => accounts.busy?.act === act && accounts.busy.id === account.id;

  /** What takes the figures' place, for a state that says more than its own column holds. */
  const saysOf = (account: AccountState): { says: ReactNode; press?: ReactNode } | null => {
    const { signIn } = account;
    const note = words.signIn(signIn, account, 'claude').note;
    switch (signIn.is) {
      case 'signedOut':
        return account.isComputer
          ? { says: t.rich('signInByTerminal', { command: () => <Code>claude</Code> }) }
          : { says: t.rich('signInEnded', { command: () => <Code>/login</Code> }), press: <TextPress lead data-testid="agents-account-ask-again" onClick={() => accounts.askAgain(account.id)}>{t('askAgain')}</TextPress> };
      case 'switched':
        return { says: t('signInChanged'), press: <TextPress lead data-testid="agents-account-accept" busy={busyWith(account, 'accept')} onClick={() => accounts.accept(account.id)}>{t('accept')}</TextPress> };
      case 'folderGone':
        return {
          says: account.folder === null ? null : <Code>{displayFolderPath(account.folder)}</Code>,
          press: <TextPress lead data-testid="agents-account-repick" busy={busyWith(account, 'repick')} onClick={() => accounts.repick(account.id, t('add.chooseFolder'))}>{t('repick')}</TextPress>,
        };
      case 'shellDecides':
        return { says: t('shellNoUsage') };
      case 'key':
        return keyOfAll === null ? { says: note } : null;
      case 'noProgram':
      case 'noShell':
      case 'asking':
        // A sentence too long for the column stands across the figures while there are none.
        return note !== null && figuresOf(account, keyOfAll) === null ? { says: note } : null;
      default:
        return null;
    }
  };

  const rowOf = (account: AccountState, index: number) => {
    const name = words.nameOf(account);
    const refused = accounts.refusal?.id === account.id ? words.refusal(accounts.refusal.why, list.accounts, 'Claude') : null;
    const place = { id: account.id, first: index === 0 && keyOfAll === null, height, refused };
    if (takenOff?.account.id === account.id && !list.accounts.includes(account)) {
      return (
        <AccountRow key={account.id} {...place} name={name} says={<span role="status">{t('takenOff')}</span>} press={<TextPress lead data-testid="agents-account-put-back" busy={accounts.busy?.act === 'putBack'} onClick={accounts.putBack}>{t('putBack')}</TextPress>} />
      );
    }
    const said = words.signIn(account.signIn, account, 'claude');
    const says = saysOf(account);
    const usage = figuresOf(account, keyOfAll);
    const usedIn = account.usedIn.length > 1 ? t('usedInMany', { count: account.usedIn.length }) : account.usedIn.length === 1 ? t('usedIn', { project: account.usedIn[0]!.split('/').findLast(Boolean) ?? '' }) : null;
    // One key for all is said above the rows, so each says whose it is instead.
    const who = account.signIn.is === 'key' && keyOfAll !== null ? { text: account.address, tone: 'known', note: null } as const : said;
    const isGone = account.signIn.is === 'folderGone';
    return (
      <AccountRow
        key={account.id}
        {...place}
        chosen={many && account.opensNewTasks}
        radio={!many || isGone ? undefined : account.canOpenNewTasks && renaming !== account.id ? radios.itemProps(choosable.indexOf(account.id)) : renaming === account.id ? 'still' : 'off'}
        name={
          renaming === account.id ? (
            <RenameField
              label={t('rename')}
              name={name}
              onDone={(next) => {
                setRenaming(null);
                if (next !== null) accounts.rename(account.id, next);
              }}
            />
          ) : many ? name : null
        }
        text={who.text}
        tone={who.tone}
        // Not a second time where it stands in the figures' place.
        note={(says === null || account.signIn.is === 'switched' ? who.note : null) ?? usedIn}
        figures={says === null && usage ? { shown: usage, words: words.figures(usage) } : null}
        says={says?.says ?? (account.usage && account.usage.is !== 'figures' ? words.noFigures(account.usage) : null)}
        press={says?.press}
        menu={
          <RowMenu
            label={t('menu', { name })}
            testId="agents-account-menu"
            items={[
              ...(isGone ? [] : [{ label: t('checkSignIn'), testId: 'agents-account-check', onChoose: () => accounts.askAgain(account.id) }]),
              ...(account.isComputer
                ? []
                : [
                    { label: t('rename'), testId: 'agents-account-rename', onChoose: () => setRenaming(account.id) },
                    ...(isGone ? [] : [{ label: t('showFolder'), testId: 'agents-account-show-folder', onChoose: () => accounts.showFolder(account.id) }]),
                    { label: t('takeOff'), testId: 'agents-account-take-off', apart: true, onChoose: () => accounts.takeOff(account.id) },
                  ]),
            ]}
          />
        }
      />
    );
  };

  return (
    <div {...keptFocus} {...(many ? { ...radios.groupProps, 'aria-labelledby': headsId } : null)} className="contents">
      {keyOfAll === null ? null : (
        <p data-testid="agents-key-of-all" className="col-span-4 col-start-2 row-start-1 flex min-h-12 items-center border-b border-[color:var(--color-divider)] text-body leading-body text-[color:var(--color-text-primary)]">
          <span>{t.rich('keyForAll', { key: () => <span className="font-mono text-label">{keyOfAll}</span> })}</span>
        </p>
      )}
      {rows.map(rowOf)}
    </div>
  );
}
