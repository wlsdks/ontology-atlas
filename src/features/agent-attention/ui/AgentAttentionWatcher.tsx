import { useEffect } from 'react';

import type { ObservedRunsStore } from '@/shared/lib/agent-runs/observed-runs';

import { knowForClosedWindow } from '@/shared/lib/desktop-shell/closed-window';

import { attention, finishedAfter } from '../model/attention-switches';
import { useAgentAttentionWatch } from '../model/use-agent-attention';
import { useDiskNews } from '../model/use-disk-news';

/** Draws nothing: it tells the person, outside the window, when an agent needs them or the disk runs out. */
export function AgentAttentionWatcher({ runs }: { runs: ObservedRunsStore }) {
  useAgentAttentionWatch(runs);
  useDiskNews();
  const waiting = attention.waiting.use();
  const byNotice = attention.systemNotification.use();
  const told = waiting && byNotice;
  const minutes = finishedAfter.use();
  const over = attention.finished.use() && byNotice && minutes > 0 ? minutes : null;
  useEffect(() => {
    knowForClosedWindow({ tellsOfWaits: told });
    return () => knowForClosedWindow({ tellsOfWaits: false });
  }, [told]);
  useEffect(() => {
    knowForClosedWindow({ tellsOfWorkOverMinutes: over });
    return () => knowForClosedWindow({ tellsOfWorkOverMinutes: null });
  }, [over]);
  return null;
}
