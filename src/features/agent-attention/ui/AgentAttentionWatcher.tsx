import { useEffect } from 'react';

import type { ObservedRunsStore } from '@/shared/lib/agent-runs/observed-runs';

import { knowForClosedWindow, STAYS_IN } from '@/shared/lib/desktop-shell/closed-window';

import { attention, finishedAfter } from '../model/attention-switches';
import { useAgentAttentionWatch } from '../model/use-agent-attention';
import { useDiskNews } from '../model/use-disk-news';

/** Moru comes for the end of long work alone, also where a notice tells of any. */
const LONG_WORK_MINUTES = 15;

/** Draws nothing: it tells the person, outside the window, when an agent needs them or the disk runs out. */
export function AgentAttentionWatcher({ runs }: { runs: ObservedRunsStore }) {
  useAgentAttentionWatch(runs);
  useDiskNews();
  const waiting = attention.waiting.use();
  const byNotice = attention.systemNotification.use();
  const told = waiting && byNotice;
  const minutes = finishedAfter.use();
  const failed = attention.failed.use();
  const finished = attention.finished.use();
  const comesOut = attention.moru.use();
  const forNews = attention.moruNews.use();
  const forShows = attention.moruShows.use();
  const over = finished && byNotice && minutes > 0 ? minutes : null;
  useEffect(() => {
    knowForClosedWindow({ tellsOfWaits: told });
    return () => knowForClosedWindow({ tellsOfWaits: false });
  }, [told]);
  useEffect(() => {
    knowForClosedWindow({ tellsOfWorkOverMinutes: over });
    return () => knowForClosedWindow({ tellsOfWorkOverMinutes: null });
  }, [over]);
  const afterWorkMinutes = finished ? minutes || LONG_WORK_MINUTES : null;
  useEffect(() => {
    if (comesOut) knowForClosedWindow({ comesOut: { forWaits: waiting, forFailures: failed, afterWorkMinutes, forNews, forShows } });
    return () => knowForClosedWindow({ comesOut: STAYS_IN });
  }, [comesOut, waiting, failed, afterWorkMinutes, forNews, forShows]);
  return null;
}
