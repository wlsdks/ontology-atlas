import { useTranslations } from 'use-intl';

import { useToast } from '@/shared/ui';

import type { NotSentReason } from './kept-panels';

/** Says on whatever screen is open that an agent closed, and that a command it had started stopped with it, or may have. */
export function useSayWorkEnded(): (known: boolean) => void {
  const t = useTranslations('agentTalk');
  const toast = useToast();
  return (known) => toast.show(t(known ? 'leaving.ended' : 'leaving.endedPerhaps'), 'error');
}

/** Says on whatever screen is open that a request was not sent, or was cut off; `named` tells which one. */
export function useSayNotSent(): (named: string | undefined, reason?: NotSentReason) => void {
  const t = useTranslations('agentTalk');
  const toast = useToast();
  return (named, reason = 'alone') => {
    const description = named?.trim().split('\n')[0];
    toast.show(
      reason === 'alone' ? t('connectStopped.body') : t(`requestNotSent.${reason}`),
      'error',
      undefined,
      description ? { description } : undefined,
    );
  };
}
