import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';

import { acceptGitKey, chooseGitAccount, followGitAccounts, gitAccountsHere, putBackGitAccount, saveGitAccount, type AccountAnswer, type AccountWanted, type GitAccountChosen, type GitAccountsNow, type GitAccountTyped } from '@/shared/lib/git/accounts';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { useLatestRef } from '@/shared/lib/use-latest-ref';

/** Where a way back leads, where that has a name: this computer's default, or an account of the list. */
export type EarlierAccount = { kind: 'default' } | { kind: 'account'; label: string } | null;

/** What the last press came to. `label` is `null` for this computer's default. */
export type AccountSaid =
  | { kind: 'chosen'; label: string | null; isByKey: boolean; undo: number; earlier: EarlierAccount; /** The account that has the name the repository had of its own. */ earlierName: string | null; /** What the repository had before and only `undo` brings back. */ onlyByUndo: GitAccountChosen['onlyByUndo'] }
  /** `left` names the settings that another program changed since, which stayed. */
  | { kind: 'undone'; earlier: EarlierAccount; left: readonly string[]; /** The account of the list that the undone choice had added. */ staysListed: string | null }
  | { kind: 'failed'; code: string; undo?: number }
  | { kind: 'unknown' };

/** What the repository has before a choice. Settings that another program changed since are no account any more. */
function standing(now: GitAccountsNow | null): EarlierAccount {
  if (now?.chosen.kind === 'this-computers') return now.defaultAccount === null ? null : { kind: 'default' };
  if (now?.chosen.kind !== 'account' || !now.chosen.matches) return null;
  const { id } = now.chosen;
  const label = now.accounts.find(({ account }) => account.id === id)?.account.label;
  return label === undefined ? null : { kind: 'account', label };
}

/**
 * The accounts as the open repository has them: read on arrival, on focus, whenever `HEAD` or the remote
 * moves, and after each change of the list. `onWritten` hears that the repository's settings changed.
 */
export function useGitAccountsHere(vaultPath: string, moved: string, onWritten: () => void) {
  const [now, setNow] = useArrivalMemory<GitAccountsNow | null>(`${vaultPath}:git-accounts`, null);
  const [said, setSaid] = useArrivalMemory<AccountSaid | null>(`${vaultPath}:git-accounts-said`, null);
  const latestSaid = useLatestRef(said);
  const [failure, setFailure] = useState<string | null>(null);
  const [isPressed, setPressed] = useState(false);
  const pressed = useRef(false);
  const latest = useRef(0);

  const read = useCallback(async () => {
    const asked = ++latest.current;
    const reply = await gitAccountsHere(vaultPath);
    if (asked !== latest.current) return;
    setFailure(reply.kind === 'failed' ? reply.failure.code : null);
    if (reply.kind === 'ok') setNow(reply.value);
  }, [vaultPath, setNow]);
  const readNow = useEffectEvent(() => void read());
  useEffect(() => {
    readNow();
  }, [vaultPath, moved]);
  useEffect(() => {
    const again = () => readNow();
    window.addEventListener('focus', again);
    const stop = followGitAccounts(again);
    return () => {
      latest.current += 1;
      window.removeEventListener('focus', again);
      stop();
    };
  }, [vaultPath]);

  /** One press at a time; a second one meanwhile does nothing. Whether it was done. */
  const press = async (run: () => Promise<AccountSaid | null>): Promise<boolean> => {
    if (pressed.current) return false;
    pressed.current = true;
    setPressed(true);
    const came = await run();
    setSaid(came);
    if (came?.kind !== 'failed') onWritten();
    pressed.current = false;
    setPressed(false);
    return came === null || came.kind === 'chosen' || came.kind === 'undone';
  };
  const notDone = (answer: Exclude<AccountAnswer<unknown>, { kind: 'done' }>): AccountSaid => answer;

  const chosen = async (wanted: AccountWanted, label: string | null, isByKey: boolean, address: string | null): Promise<AccountSaid> => {
    const earlier = standing(now);
    const answer = await chooseGitAccount(vaultPath, wanted, address);
    return answer.kind === 'done' ? { kind: 'chosen', label, isByKey, earlier, ...answer.did } : notDone(answer);
  };

  return {
    now,
    failure,
    said,
    isPressed,
    read,
    forgetSaid: () => setSaid(null),
    /** The panel closed, so what was said was read. Only a choice stays, for it holds the way back. */
    forgetRead: useCallback(() => {
      if (latestSaid.current?.kind !== 'chosen') setSaid(null);
    }, [latestSaid, setSaid]),
    chooseDefault: () => press(() => chosen({ kind: 'this-computers' }, null, false, null)),
    choose: (id: string, label: string, isByKey: boolean, address: string | null) => press(() => chosen({ kind: 'listed', id }, label, isByKey, address)),
    /** `onSaved` hears the new account's id also where choosing it then fails: another try must not add it twice. */
    saveAndChoose: (account: GitAccountTyped, address: string | null, onSaved: (id: string) => void) =>
      press(async () => {
        const saved = await saveGitAccount(account);
        if (saved.kind !== 'done') return notDone(saved);
        onSaved(saved.did.id);
        return chosen({ kind: 'listed', id: saved.did.id }, account.label, account.signsIn.kind === 'key', address);
      }),
    putBack: ({ undo, earlier }: Extract<AccountSaid, { kind: 'chosen' }>) =>
      press(async () => {
        const answer = await putBackGitAccount(vaultPath, undo);
        if (answer.kind === 'done') return { kind: 'undone', earlier, ...answer.did };
        return answer.kind === 'failed' && answer.code !== 'git-account-undo-gone' ? { ...answer, undo } : notDone(answer);
      }),
    acceptKey: (key: string) =>
      press(async () => {
        const answer = await acceptGitKey(vaultPath, key);
        return answer.kind === 'done' ? null : notDone(answer);
      }),
  };
}

export type GitAccountsHere = ReturnType<typeof useGitAccountsHere>;
