import { useEffect, useMemo, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';

import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import type { WorktreeOnDisk } from '@/shared/contract/work-status';
import { MOTION } from '@/shared/motion/tokens';
import { LiveAnnouncer } from '@/shared/ui';
import { basesOf, CleanupSeat, diskFiguresOf, diskNow, DiskRuleRow, leaveQuestion, portLinesOf, pressStop, putBackRemoved, useCleanup, useDiskRun, useLastSamples, useServerStops, type Monitor } from '@/widgets/work-monitor';

import { headerStateOf } from '../../model/clean-up-header';
import { cleanUpLayoutOf } from '../../model/clean-up-layout';
import { cleanUpRowsOf, gbOf, sumGb, type CleanUpRows } from '../../model/clean-up-rows';
import { leaveCleanUp, pressAgain, pressCleanUp, useCleanUpRun } from '../../model/clean-up-run';
import { cacheStanding, mergedStanding } from '../../model/clean-up-turns';
import { useBox } from '../chart/Drawing';
import { CleanUpHeader } from './CleanUpHeader';
import { DiskBar } from './DiskBar';
import { Groups } from './Groups';
import { useCleanupPlan } from './use-cleanup-plan';
import { useHeaderWords } from './use-header-words';

const SIDES = 64;

const unread = (worktreeId: string): WorktreeOnDisk => ({ worktreeId, heldBytes: null, wholeProfileBytes: 0, outputStays: null });
/** Before the sizes and the plan are known every worktree stands as one that stays. */
const allKept = ({ merged, cache, kept }: CleanUpRows): CleanUpRows => ({ merged: [], branches: [], cache: [], kept: [...merged, ...cache, ...kept].map((row) => ({ ...row, bytes: undefined })) });

/** What can go from this computer's disk and what stays, with the one press that takes it. */
export function CleanUpTab({ monitor }: { monitor: Monitor }) {
  const { root, visible, worktrees, load, nowMs } = monitor;
  const page = useRef<HTMLDivElement>(null);
  const box = useBox(page);
  const isReduced = usePrefersReducedMotion();
  const { run, isElsewhere, hasFoundMore, planChanges } = useCleanUpRun(root);
  const cleanup = useCleanup();
  const disk = useDiskRun(root, visible, run ? 'space' : 'worktrees');
  const offered = diskNow(disk);
  const isUntold = disk.isAnswered && offered === null;

  const { latest, offersStand } = useLastSamples(monitor);
  const sessions = monitor.sessions.filter((session) => session.endedAtMs === null);
  const lines = load.namesGone || !latest?.ports ? null : portLinesOf(latest.ports, sessions);
  const stops = useServerStops({ root, list: page, lines, begunAfterMs: load.begunAfterMs, offersStand, nowMs });
  useEffect(() => leaveQuestion, []);
  useEffect(() => leaveCleanUp, []);

  // What the plan is judged from: the heads, the sizes' time, the servers that ended and what a press found.
  const madeOf = [planChanges, offered?.figure?.readAt, stops.announced, ...worktrees.map(({ id, head, standing }) => `${id} ${head} ${standing}`)].join('\n');
  const { isAnswered, plan: told } = useCleanupPlan(root, visible && run === null, madeOf);
  const held = isUntold ? worktrees.map(({ id }) => unread(id)) : disk.worktrees;
  const { servers } = stops;
  const now = cleanUpRowsOf({ worktrees, held, plan: told, servers: servers ?? [] });
  const isMeasuring = run === null && (held === null || !isAnswered);
  const rows = run?.rows ?? (isMeasuring ? allKept(now) : now);
  const ownCleanup = run?.hasRemoval ? cleanup : null;
  const plan = ownCleanup?.plan ?? told;

  const state = headerStateOf({ isAnswered: disk.isAnswered, isMeasuring, rows, run, isElsewhere, cleanup, clearing: offered?.clearing ?? null, isRuleOn: offered?.rule?.keepsFree != null, hasFoundMore });
  const wordsOf = useHeaderWords(basesOf(plan).base, cleanup.failure);
  const words = wordsOf(state);
  const isTold = state.kind === 'working' || state.kind === 'ended' || state.kind === 'stopping' || (state.kind === 'ready' && state.hasFoundMore);

  const figures = offered && diskFiguresOf(offered);
  const isRunning = run !== null && run.phase !== 'ended';
  const freeGb = isRunning && offered && run.freeBytes !== null ? diskFiguresOf({ ...offered, freeBytes: run.freeBytes }).freeGb : (figures?.freeGb ?? 0);
  const freeAtPressGb = run && offered && run.freeBeforeBytes !== null ? diskFiguresOf({ ...offered, freeBytes: run.freeBeforeBytes }).freeGb : freeGb;
  const goesGb = sumGb(rows.merged) + sumGb(rows.cache);
  const parts = useMemo(() => [
    ...rows.merged.map((row) => ({ id: row.id, wholeGb: gbOf(row), leftGb: mergedStanding(row, ownCleanup).leftGb })),
    ...rows.cache.map((row) => ({ id: row.id, wholeGb: gbOf(row), leftGb: cacheStanding(row, run?.turns.get(row.id)).leftGb })),
  ], [rows, ownCleanup, run]);

  const sheet = box && { width: Math.max(0, box.width - SIDES), height: box.height };
  const diskHeight = sheet ? cleanUpLayoutOf(rows, { ...sheet, isMeasuring, isUnfolded: false }).diskHeight : 0;
  const isKnown = disk.isAnswered && worktrees.length > 0;
  return (
    <div ref={page} data-testid="computer-clean-up" data-state={state.kind} className="flex min-h-0 flex-1 flex-col pb-5 pt-5 text-body leading-body tabular-nums text-[color:var(--color-text-secondary)]">
      <div className="flex-none px-8">
        <CleanUpHeader state={state} words={words} space={figures ? { freeGb, totalGb: figures.totalGb } : null} actions={{
          press: () => void pressCleanUp(root, rows, offered?.freeBytes ?? null),
          again: () => void pressAgain(),
          stop: () => void pressStop(),
          putBack: () => putBackRemoved(),
        }} />
        {figures && sheet ? <DiskBar height={diskHeight} totalGb={figures.totalGb} staysGb={Math.max(0, figures.totalGb - freeAtPressGb - goesGb)} freeGb={freeGb} parts={parts} /> : null}
      </div>
      <div className="relative mt-6 min-h-0 flex-1 border-t border-[color:var(--color-divider)]">
        <AnimatePresence initial={false}>
          {sheet && isKnown ? (
            <motion.div key={isMeasuring ? 'measuring' : 'known'} layoutScroll initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={isReduced ? MOTION.fast : MOTION.slow}
              className="scrollbar-subtle absolute inset-0 overflow-y-auto px-8 pt-4">
              <Groups rows={rows} box={sheet} isMeasuring={isMeasuring} plan={plan} run={run} cleanup={ownCleanup} stops={run ? null : stops} />
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>
      <div className="mt-5 h-7 flex-none px-8">{offered?.rule ? <DiskRuleRow rule={offered.rule} isRefused={disk.isRuleRefused} /> : null}</div>
      <LiveAnnouncer message={isTold && words ? words : stops.announced} />
      <CleanupSeat />
    </div>
  );
}
