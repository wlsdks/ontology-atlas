import { useFormatter, useTranslations } from 'use-intl';

import type { JobEntry } from '@/shared/contract/organization';

/** Who a rule is signed by, and its day, as one short line. */
export function useSignedLine() {
  const t = useTranslations('teachAi');
  const format = useFormatter();
  return (rule: JobEntry) => {
    const day = format.dateTime(new Date(`${rule.day}T00:00:00`), { month: 'long', day: 'numeric' });
    return {
      day,
      line: rule.typedBy === rule.decidedBy
        ? t('rules.signed', { name: rule.decidedBy, day })
        : t('rules.signedByTwo', { decided: rule.decidedBy, typed: rule.typedBy }),
      short: t('rules.signed', { name: rule.decidedBy, day: format.dateTime(new Date(`${rule.day}T00:00:00`), { month: 'short', day: 'numeric' }) }),
    };
  };
}
