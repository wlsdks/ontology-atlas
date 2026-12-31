import { useCallback } from 'react';
import { useTranslations } from 'use-intl';

import { nameOfProgram } from '@/shared/lib/agent-chat/talk/talk-program';

import { NOT_BEGUN, readTalkTrouble } from './talk-trouble';

const NEVER_BEGAN = ['no-program', 'wrapped', 'ended-at-once', 'not-heard'] as const;
/** The words never reached the agent's line, as where it stands at a question of its own. */
const NOT_ENTERED = 'answer-cut-short:not-entered';

/** Why a run no screen showed came to nothing, as the run history keeps it; `null` where nothing here knows the words. */
export function useUnseenFailure(): (summary: string) => string | null {
  const trouble = useTranslations('agentTalk.trouble');
  const notBegun = useTranslations('agentTalk.talk.notBegun');
  return useCallback((summary) => {
    const program = nameOfProgram('claude-code');
    if (summary === NOT_ENTERED) return notBegun('not-heard', { program });
    const why = NEVER_BEGAN.find((known) => summary === `${NOT_BEGUN}${known}`);
    if (why) return notBegun(why, { program });
    switch (readTalkTrouble(summary).kind) {
      case 'limit': return trouble('limit.title');
      case 'auth': return trouble('auth.titleClaude');
      case 'model': return trouble('model.title');
      default: return null;
    }
  }, [notBegun, trouble]);
}
