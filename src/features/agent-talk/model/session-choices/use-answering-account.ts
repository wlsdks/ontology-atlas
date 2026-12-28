import { useCallback, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';

import type { AnsweringAccount, TalksOf } from '@/shared/contract/task-asks';

import { pageTalkWire } from '../talk/page-talk-wire';

/** The account of Claude Code that answers in a conversation, by its name. `null` before `ask`, and where the person has one alone. */
export function useAnsweringAccount(): { name: string | null; ask: (of: TalksOf, opened: string | null) => void } {
  const t = useTranslations('agentTalk');
  const [account, setAccount] = useState<AnsweringAccount | null>(null);
  const asked = useRef(0);
  const ask = useCallback((of: TalksOf, opened: string | null) => {
    const turn = asked.current += 1;
    setAccount(null);
    void pageTalkWire.account(of, opened).then((told) => {
      if (asked.current === turn) setAccount(told);
    });
  }, []);
  return { name: account && (account.kind === 'of-the-list' ? account.name : t('answerer.terminalAccount')), ask };
}
