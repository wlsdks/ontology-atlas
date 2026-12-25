import { useEffect } from 'react';

import type { ObservedRunsStore } from '@/shared/lib/agent-runs/observed-runs';

import { knowForClosedWindow } from '@/shared/lib/desktop-shell/closed-window';

import { attention } from '../model/attention-switches';
import { useAgentAttentionWatch } from '../model/use-agent-attention';
import { useDiskNews } from '../model/use-disk-news';

/** Draws nothing: it tells the person, outside the window, when an agent needs them or the disk runs out. */
export function AgentAttentionWatcher({ runs }: { runs: ObservedRunsStore }) {
  useAgentAttentionWatch(runs);
  useDiskNews();
  const waiting = attention.waiting.use();
  const byNotice = attention.systemNotification.use();
  const told = waiting && byNotice;
  useEffect(() => {
    knowForClosedWindow({ tellsOfWaits: told });
    return () => knowForClosedWindow({ tellsOfWaits: false });
  }, [told]);
  return null;
}
