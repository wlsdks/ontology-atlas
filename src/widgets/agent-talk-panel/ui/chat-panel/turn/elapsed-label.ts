import { elapsedParts } from '@/shared/lib/agent-activity/elapsed';

import type { ChatT } from '../chat-panel-props';

export function elapsedLabel(t: ChatT, elapsedMs: number): string {
  const { hours, minutes, seconds } = elapsedParts(elapsedMs);
  if (hours > 0) return t('elapsedHours', { hours, minutes });
  if (minutes > 0) return t('elapsedMinutes', { minutes, seconds });
  return t('elapsedSeconds', { seconds });
}
