import { useCallback } from 'react';
import { useTranslations } from 'use-intl';

import { openRefusalOf, readTalkTrouble } from '@/features/agent-talk';
import { isOfTheAccount } from '@/shared/lib/agent-chat/talk/account-refusal';
import { nameOfProgram } from '@/shared/lib/agent-chat/talk/talk-program';
import type { WhyNotBegun } from '@/shared/contract/task-asks';
import { useKnownFailure } from '@/shared/lib/organization/use-known-failure';

import type { NoAnswer } from '../model/job-work';

export interface RunFailure {
  sentence: string;
  /** The program whose sign-in or account Agents mends, where that is what helps. */
  repair: { runtimeId: string } | null;
  /** What the program said, for a person who wants to look. */
  raw: string | null;
}

/** What a run that gave no answer says: the chat's own sentence where it knows the trouble, else `otherwise`. */
export function useRunFailure(): (failed: { refusal: unknown; noAnswer: NoAnswer | null }, otherwise: string) => RunFailure {
  const t = useTranslations('agentTalk.trouble');
  const tTeach = useTranslations('teachAi');
  const tNotBegun = useTranslations('agentTalk.talk.notBegun');
  const knownFailure = useKnownFailure();
  return useCallback(({ refusal, noAnswer }, otherwise) => {
    if (!noAnswer) return { sentence: knownFailure(refusal) ?? otherwise, repair: null, raw: null };
    const { runtimeId, error, lines } = noAnswer;
    const { kind, detail } = readTalkTrouble(error);
    // Atlas's own mark for a program that ended, or was not started, says nothing to a reader.
    const said = !detail || kind === 'exited' || kind === 'folderLeft' || lines.some((line) => line.includes(detail)) ? lines : [detail, ...lines];
    const raw = said.join('\n') || null;
    switch (kind) {
      case 'limit': return { sentence: t('limit.title'), repair: null, raw };
      case 'auth': return { sentence: t('auth.titleClaude'), repair: { runtimeId }, raw };
      case 'model': return { sentence: t('model.title'), repair: null, raw };
      case 'talkOpen': {
        const refusal = openRefusalOf(error);
        return { sentence: refusal.is === 'refused' ? knownFailure({ code: refusal.code }) ?? otherwise : tNotBegun(refusal.why as WhyNotBegun | 'not-heard', { program: nameOfProgram('claude-code') }), repair: refusal.is === 'refused' && isOfTheAccount(refusal.code) ? { runtimeId } : null, raw: lines.join('\n') || null };
      }
      case 'unknown': return { sentence: error === '' && lines.length > 0 ? tTeach('unreadAnswer', { agent: nameOfProgram('claude-code') }) : otherwise, repair: null, raw };
      case 'exited':
      case 'folderLeft':
      case 'talkGone':
      case 'talkElsewhere':
      case 'talkLost': return { sentence: otherwise, repair: null, raw };
    }
  }, [knownFailure, t, tNotBegun, tTeach]);
}
