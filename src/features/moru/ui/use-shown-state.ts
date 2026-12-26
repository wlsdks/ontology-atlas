import { useEffect, useState } from 'react';

import { holdFor } from '@/shared/lib/scheduling/delays';

import { msToNextQuietMinute, quietMinutes, shownState, type MoruState, type TalkFacts } from '../model/shown-state';

/** The state he shows now and the quiet minutes behind it, moved by one timer a minute and only while a turn runs. */
export function useShownState(facts: TalkFacts): { state: MoruState; minutes: number } {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const newestStepAt = facts.working?.newestStepAt ?? null;
  useEffect(() => {
    if (newestStepAt === null) return;
    return holdFor(() => setNowMs(Date.now()), msToNextQuietMinute(newestStepAt, Date.now()));
  }, [newestStepAt, nowMs]);
  return { state: shownState(facts, nowMs), minutes: newestStepAt === null ? 0 : quietMinutes(newestStepAt, nowMs) };
}
