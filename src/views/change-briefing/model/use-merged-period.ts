import { useLayoutEffect } from 'react';

import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { lookAtGitAgain } from '@/shared/lib/open-vault/git-look';
import type { LookStart, MergedSinceLook, WhichLook } from '@/shared/contract/git-history';
import { mergedWork } from './atlas-commits';
import type { BriefingPeriod } from './briefing-model';
import { useSinceLook, type SinceLook } from './use-since-look';

export type MergedPeriod = 'since' | BriefingPeriod;

type ReadLook = Extract<SinceLook, { kind: 'read' }>;
type LaterStart = Exclude<LookStart, { kind: 'first' }>;

/** The period "Since you last looked", as the page shows it. */
export interface SincePeriod {
  look: MergedSinceLook;
  start: LaterStart;
  /** `null` where the commit last seen is not in the branch, so the dates are read instead. */
  changes: ReadLook['changes'];
  which: WhichLook;
  /** The look asked for is not read yet, and the one shown stands in its bar. */
  isTurning: boolean;
  refresh: () => void;
}

interface Pick {
  visit: string;
  period: MergedPeriod;
  which: WhichLook;
}

const FIRST_VISIT = 'first';

const laterStart = (look: SinceLook): LaterStart | null => (look.kind === 'read' && look.look.start.kind !== 'first' ? look.look.start : null);

/**
 * Which period Merged shows. It opens on what was merged since the last look, and a period the person
 * picks holds until their next visit, which begins where Rust says the list now starts.
 */
export function useMergedPeriod(root: string | null, project: string | null, memory: string, isHeld: boolean) {
  /* No other screen need ask Git of this folder, so what was kept from the last visit here may be old. Told before
     the page's effects, or each question would go out twice. */
  useLayoutEffect(() => { lookAtGitAgain(); }, []);
  const [pick, setPick] = useArrivalMemory<Pick | null>(`${memory}:merged-period`, null);
  const latest = useSinceLook(root, project, 'latest', isHeld);
  const start = laterStart(latest);
  const visit = start === null ? FIRST_VISIT : String(start.at);
  const held = pick?.visit === visit ? pick : null;
  const opensOn: MergedPeriod = start === null ? 'day' : 'since';
  const period = held?.period === 'since' && start === null ? 'day' : held?.period ?? opensOn;
  const which = period === 'since' ? held?.which ?? 'latest' : 'latest';
  const before = useSinceLook(root, which === 'before' ? project : null, 'before', isHeld);
  const beforeStart = laterStart(before);

  let since: SincePeriod | null = null;
  if (period === 'since' && start !== null && latest.kind === 'read') {
    const refresh = () => { latest.refresh(); if (before.kind === 'read') before.refresh(); };
    since = beforeStart !== null && before.kind === 'read'
      ? { look: before.look, start: beforeStart, changes: before.changes, which, isTurning: false, refresh }
      : { look: latest.look, start, changes: latest.changes, which, isTurning: before.kind === 'reading', refresh };
  }
  const news = latest.kind === 'read' ? latest.changes?.data : null;
  const isCounted = news?.status === 'measured' || news?.status === 'partial';
  return {
    period,
    since,
    isDeciding: latest.kind === 'reading',
    canSince: start !== null,
    /** The changes this computer holds that were not on screen yet; 0 also where that is unknown. */
    newCount: news && isCounted ? mergedWork(news.commits).length : 0,
    /** Names the branch's bookmark. */
    line: latest.kind === 'read' ? latest.look.line : null,
    isFirstVisit: latest.kind === 'read' && start === null,
    choose: (next: MergedPeriod) => setPick({ visit, period: next, which: 'latest' }),
    turn: (next: WhichLook) => setPick({ visit, period: 'since', which: next }),
  };
}
