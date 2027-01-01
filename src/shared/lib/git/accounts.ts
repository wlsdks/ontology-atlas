import type { AccountSignIn, AccountWanted, ComesTo, GitAccountHere, GitAccountList, GitAccountRow, GitAccountsNow, GitAccountTyped, SettingLine, SignInTyped } from '@/shared/contract/git-accounts';
import { offerAndPress, type Pressed } from '@/shared/lib/atlas-client/act';
import { call, type Acts, type SharedCode } from '@/shared/lib/atlas-client/call';
import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';

export type { AccountSignIn, AccountWanted, ComesTo, GitAccountHere, GitAccountList, GitAccountRow, GitAccountsNow, GitAccountTyped, SettingLine, SignInTyped };

/** The list changed, here or in Settings, or a repository got another account. */
const followers = new Set<() => void>();

export function followGitAccounts(onChange: () => void): () => void {
  followers.add(onChange);
  return () => void followers.delete(onChange);
}

type GitAccountAct = 'git_account_choose' | 'git_account_put_back' | 'git_account_remove' | 'git_account_save' | 'git_key_accept';

/** `unknown`: the answer was lost, so the change may stand. */
export type AccountAnswer<Did> = { kind: 'done'; did: Did } | { kind: 'failed'; code: string } | { kind: 'unknown' };

function answerOf<Name extends GitAccountAct>(pressed: Pressed<Name> | { kind: 'failed'; failure: { code: Acts[Name]['code'] | SharedCode } }): AccountAnswer<Acts[Name]['did']> {
  if (pressed.kind === 'failed') return { kind: 'failed', code: pressed.failure.code };
  const became = pressed.kind === 'ok' ? pressed.value[0] : undefined;
  if (became?.kind === 'done') return { kind: 'done', did: became.did };
  return became?.kind === 'not-done' ? { kind: 'failed', code: became.failure.code } : { kind: 'unknown' };
}

async function heard<Answer>(answer: Promise<Answer>): Promise<Answer> {
  const came = await answer;
  for (const tell of followers) tell();
  return came;
}

export const keptGitAccounts = () => call('git_accounts_kept', {});

export const gitAccountsHere = (vaultPath: string) => call('git_accounts_here', { vaultPath });

/** Writes to the repository's own settings alone. `address` is the SSH address, where `origin` needs one typed. */
export const chooseGitAccount = (vaultPath: string, account: AccountWanted, address: string | null) => heard(offerAndPress('git_account_choose', { vaultPath, account, address }).then(answerOf<'git_account_choose'>));

export const putBackGitAccount = (vaultPath: string, undo: number) => heard(offerAndPress('git_account_put_back', { vaultPath, undo }).then(answerOf<'git_account_put_back'>));

/** It changes no repository. */
export const saveGitAccount = (account: GitAccountTyped) => heard(offerAndPress('git_account_save', { account }).then(answerOf<'git_account_save'>));

/** It changes no repository. */
export const removeGitAccount = (id: string) => heard(offerAndPress('git_account_remove', { id }).then(answerOf<'git_account_remove'>));

/** For a key that the repository named itself and the person saw. */
export const acceptGitKey = (vaultPath: string, key: string) => heard(offerAndPress('git_key_accept', { vaultPath, key }).then(answerOf<'git_key_accept'>));

/** The place of the key the person picks in the system's window. Nobody opens the file. */
export const pickGitKey = async (dialogTitle: string): Promise<string | null> => (await nativeInvoke()?.<string | null>('git_key_pick', { dialogTitle })) ?? null;
