import { useTranslations } from 'use-intl';

import type { AcpRefusalReason } from '@/features/acp-session';
import { problemReasonKey } from '@/shared/lib/organization/problem-reason';

/** A write refused without a card: what it named and, when a rule of its own refused it, that rule in words. */
export function RefusedNotice({ what, because }: { what: string; because?: AcpRefusalReason }) {
  const t = useTranslations('acpChat');
  const tOrganization = useTranslations('organization');
  if (!because) return t('notice.autoRefused', { detail: what });
  const reasons = 'only' in because
    ? [t(because.only === 'organization' ? 'notice.onlyOrganization' : 'notice.onlyDeliverables')]
    : because.problems.map(({ code }) => tOrganization(problemReasonKey(code), { key: code.split(':')[1] ?? '' }));
  return t('notice.autoRefusedFor', { detail: what, reason: [...new Set(reasons)].join(' · ') });
}
