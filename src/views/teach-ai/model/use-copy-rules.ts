import { useCallback } from 'react';
import { useTranslations } from 'use-intl';

import { copyText } from '@/shared/lib/clipboard/copy-text';
import { jobCopy } from '@/shared/lib/organization/taught-jobs';
import { todayStamp } from '@/shared/lib/organization/today-stamp';
import { useKnownFailure } from '@/shared/lib/organization/use-known-failure';
import { useToast } from '@/shared/ui';

/**
 * Copies a job's standing rules for an AI that cannot see the folder. The sentence before them keeps
 * that AI from filling in what nobody decided: without it, 4 of 5 trial answers promised a delivery
 * date and with it none did (2026-12-25, Claude).
 */
export function useCopyRules(rootPath: string) {
  const t = useTranslations('teachAi');
  const toast = useToast();
  const knownFailure = useKnownFailure();
  return useCallback(async (jobPath: string) => {
    try {
      const reply = await jobCopy(rootPath, jobPath, { question: t('copy.question'), decidedBy: t('copy.decidedBy'), day: t('copy.day') });
      if (reply.kind === 'failed') throw reply.failure;
      const { text, leftOut } = reply.value;
      if (!(await copyText(`${t('copy.lead', { day: todayStamp() })}\n\n${text}`))) throw new Error('clipboard-refused');
      toast.show(leftOut > 0 ? t('copy.doneWithout', { count: leftOut }) : t('copy.done'), leftOut > 0 ? 'warning' : 'success', undefined, { description: t('copy.after') });
    } catch (error) {
      toast.show(t('copy.failed', { reason: knownFailure(error) ?? '' }).trim(), 'error');
    }
  }, [knownFailure, rootPath, t, toast]);
}
