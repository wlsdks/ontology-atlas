import { useCallback } from 'react';
import { useTranslations } from 'use-intl';

import { authRepairOf, readAcpTrouble } from '@/features/acp-session';
import { useKnownFailure } from '@/shared/lib/organization/use-known-failure';

import type { NoAnswer } from '../model/job-work';

export interface RunFailure {
  sentence: string;
  /** The program to sign in to here, or to set up on Agents, where that is what helps. */
  repair: { kind: 'signIn' | 'setUp'; runtimeId: string } | null;
  /** What the program said, for a person who wants to look. */
  raw: string | null;
}

/** What a run that gave no answer says: the chat's own sentence where it knows the trouble, else `otherwise`. */
export function useRunFailure(): (failed: { refusal: unknown; noAnswer: NoAnswer | null }, otherwise: string) => RunFailure {
  const t = useTranslations('acpChat.trouble');
  const knownFailure = useKnownFailure();
  return useCallback(({ refusal, noAnswer }, otherwise) => {
    if (!noAnswer) return { sentence: knownFailure(refusal) ?? otherwise, repair: null, raw: null };
    const { runtimeId, error, lines } = noAnswer;
    const { kind, detail } = readAcpTrouble(error, lines);
    // Atlas's own mark for a program that ended says nothing to a reader.
    const said = !detail || kind === 'exited' || lines.some((line) => line.includes(detail)) ? lines : [detail, ...lines];
    const raw = said.join('\n') || null;
    switch (kind) {
      case 'limit': return { sentence: t('limit.title'), repair: null, raw };
      case 'network': return { sentence: t('network.title'), repair: null, raw };
      case 'launch': return { sentence: t('launch.title'), repair: { kind: 'setUp', runtimeId }, raw };
      case 'auth': return authRepairOf(runtimeId).tool === 'claude'
        ? { sentence: t('auth.titleClaude'), repair: { kind: 'signIn', runtimeId }, raw }
        : { sentence: t('auth.title'), repair: { kind: 'setUp', runtimeId }, raw };
      case 'install':
      case 'timeout':
      case 'exited':
      case 'unknown': return { sentence: otherwise, repair: null, raw };
    }
  }, [knownFailure, t]);
}
