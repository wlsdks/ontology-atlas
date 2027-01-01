import { useState } from 'react';
import { useTranslations } from 'use-intl';

import type { AgentActivityFeed } from '../model/use-agent-activity-feed';
import { isVerifiedCompletion, isVerifiedRead } from '../model/verified-work';

/**
 * For a screen reader alone: an agent reads the map, and that work has ended. The status beside it is a
 * button, whose words change unannounced. The region stands empty before, as one that comes with its words is often not read.
 */
export function AgentWorkSpoken({ feed }: { feed: Pick<AgentActivityFeed, 'showStatus' | 'work'> }) {
  const t = useTranslations('agentActivity.spoken');
  const [hasRead, setHasRead] = useState(false);
  const isReading = feed.showStatus && isVerifiedRead(feed.work);
  const hasEnded = feed.showStatus && hasRead && isVerifiedCompletion(feed.work);
  // Only an end that follows a read is told, so other work in between forgets it.
  const keeps = isReading || hasEnded;
  if (hasRead !== keeps) setHasRead(keeps);
  return (
    <span role="status" aria-live="polite" aria-atomic="true" data-testid="agent-work-spoken" className="sr-only">
      {isReading ? t('reading') : hasEnded ? t('ended') : null}
    </span>
  );
}
