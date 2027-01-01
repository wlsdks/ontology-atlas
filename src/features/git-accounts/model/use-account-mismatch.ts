import { useState } from 'react';

import { useGitAccountsHere, type AccountSaid } from './use-git-accounts-here';

export interface AccountMismatch {
  label: string;
  isPressed: boolean;
  /** What this line's own press came to, where the account is still not in use. */
  said: AccountSaid | null;
  useAgain: () => void;
}

/** The account chosen for the repository, while its name, its email or its sign-in is no longer the one that stands. */
export function useAccountMismatch(vaultPath: string, head: string | null | undefined, onWritten: () => void): AccountMismatch | null {
  const accounts = useGitAccountsHere(vaultPath, String(head), onWritten);
  const [hasPressed, setHasPressed] = useState(false);
  const chosen = accounts.now?.chosen;
  if (chosen?.kind !== 'account' || chosen.matches) return null;
  const account = accounts.now?.accounts.find((each) => each.account.id === chosen.id)?.account;
  if (!account) return null;
  const { id, label, signsIn } = account;
  return {
    label,
    isPressed: accounts.isPressed,
    said: hasPressed ? accounts.said : null,
    useAgain: () => {
      setHasPressed(true);
      void accounts.choose(id, label, signsIn.kind === 'key', null);
    },
  };
}
