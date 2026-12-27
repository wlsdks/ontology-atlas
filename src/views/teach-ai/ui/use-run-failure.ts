import { useCallback } from 'react';
import { useTranslations } from 'use-intl';

import { asksForSignIn, openRefusalOf, readAcpTrouble } from '@/features/acp-session';
import { nameOfProgram } from '@/shared/lib/agent-chat/talk/talk-program';
import type { WhyNotBegun } from '@/shared/contract/task-asks';
import { useKnownFailure } from '@/shared/lib/organization/use-known-failure';

import type { NoAnswer } from '../model/job-work';

export interface RunFailure {
  sentence: string;
  /** The program to sign in to or to set up, both on Agents, where that is what helps. */
  repair: { kind: 'signIn' | 'setUp'; runtimeId: string } | null;
  /** What the program said, for a person who wants to look. */
  raw: string | null;
}

/** What a run that gave no answer says: the chat's own sentence where it knows the trouble, else `otherwise`. */
export function useRunFailure(): (failed: { refusal: unknown; noAnswer: NoAnswer | null }, otherwise: string) => RunFailure {
  const t = useTranslations('acpChat.trouble');
  const tNotBegun = useTranslations('acpChat.talk.notBegun');
  const tSetup = useTranslations('agentSetup');
  const knownFailure = useKnownFailure();
  return useCallback(({ refusal, noAnswer }, otherwise) => {
    if (!noAnswer) return { sentence: knownFailure(refusal) ?? otherwise, repair: null, raw: null };
    const { runtimeId, error, lines } = noAnswer;
    const { kind, detail } = readAcpTrouble(error, lines);
    const neverSignedIn = asksForSignIn(error);
    // Atlas's own mark for a program that ended, or was not started, says nothing to a reader.
    const said = !detail || kind === 'exited' || neverSignedIn || lines.some((line) => line.includes(detail)) ? lines : [detail, ...lines];
    const raw = said.join('\n') || null;
    switch (kind) {
      case 'limit': return { sentence: t('limit.title'), repair: null, raw };
      case 'network': return { sentence: t('network.title'), repair: null, raw };
      case 'launch': return { sentence: t('launch.title'), repair: { kind: 'setUp', runtimeId }, raw };
      case 'auth': return { sentence: neverSignedIn ? tSetup('inAgents.why') : t('auth.titleClaude'), repair: { kind: 'signIn', runtimeId }, raw };
      case 'talkOpen': {
        const refusal = openRefusalOf(error);
        return { sentence: refusal.is === 'refused' ? knownFailure({ code: refusal.code }) ?? otherwise : tNotBegun(refusal.why as WhyNotBegun | 'not-heard', { program: nameOfProgram('claude-code') }), repair: null, raw: lines.join('\n') || null };
      }
      // A turn here has no tools, so it is never put in a mode that asks.
      case 'mode':
      case 'modeInNewChat':
      case 'keptAllows':
      case 'install':
      case 'timeout':
      case 'exited':
      case 'talkGone':
      case 'talkElsewhere':
      case 'talkLost':
      case 'unknown': return { sentence: otherwise, repair: null, raw };
    }
  }, [knownFailure, t, tNotBegun, tSetup]);
}
