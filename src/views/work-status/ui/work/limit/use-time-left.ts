import { useTranslations } from 'use-intl';

import { timeLeftOf } from '@/features/agent-accounts';

/** How long is left, in its two largest units. */
export function useTimeLeft(): (ms: number) => string {
  const t = useTranslations('workStatus.conversation.limit.left');
  return (ms) => {
    const { is, ...left } = timeLeftOf(ms);
    return t(is, left);
  };
}
