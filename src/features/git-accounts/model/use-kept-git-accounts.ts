import { useEffect, useState } from 'react';

import { followGitAccounts, keptGitAccounts, type GitAccountList } from '@/shared/lib/git/accounts';

/** The accounts of this computer: `null` until they were read, and the code of why they could not be. */
export function useKeptGitAccounts(): { kept: GitAccountList | null; failure: string | null } {
  const [answer, setAnswer] = useState<{ kept: GitAccountList | null; failure: string | null }>({ kept: null, failure: null });
  useEffect(() => {
    let isHere = true;
    const read = () =>
      void keptGitAccounts().then((reply) => {
        if (isHere) setAnswer(reply.kind === 'ok' ? { kept: reply.value, failure: null } : { kept: null, failure: reply.failure.code });
      });
    read();
    window.addEventListener('focus', read);
    const stop = followGitAccounts(read);
    return () => {
      isHere = false;
      window.removeEventListener('focus', read);
      stop();
    };
  }, []);
  return answer;
}
