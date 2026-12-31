import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { useTranslations } from 'use-intl';

import type { WorktreeOnDisk } from '@/shared/contract/work-status';
import { cn } from '@/shared/lib/cn';
import { useFailureLookup } from '@/shared/lib/failures/use-failure-sentence';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { MOTION } from '@/shared/motion/tokens';
import { LiveAnnouncer } from '@/shared/ui';
import { amountGb, basesOf, CleanupSeat, diskFiguresOf, diskNow, DiskRuleChoice, gainedGb, isCleanupBusy, leaveQuestion, portLinesOf, pressStop, putBackRemoved, rereadWorktrees, useCleanup, useDiskRun, useLastSamples, useServerStops, type DiskRun, type Monitor } from '@/widgets/work-monitor';

import { headerStateOf } from '../../model/clean-up-header';
import { clearableOthers } from '../../model/clean-up-others';
import { cleanUpRowsOf } from '../../model/clean-up-rows';
import { leaveCleanUp, pressAgain, pressCleanUp, sizesWanted, takeOtherSize, takeOwnSizes, useCleanUpRun } from '../../model/clean-up-run';
import { cacheStanding, diskPart, mergedStanding, staysGbOf } from '../../model/clean-up-turns';
import { waitingRowsOf } from '../../model/clean-up-waiting';
import { useBox } from '../chart/Drawing';
import { Card, FactList } from '../frame/AreaParts';
import { Box, QUIET } from '../frame/Box';
import { Panes } from '../frame/Panes';
import { LaterCard, MoreCard, PressCard, PutBackCard } from './AreaCards';
import { CleanUpArea } from './CleanUpArea';
import { CleanUpList } from './CleanUpList';
import { DiskPlate, type DiskShares, type LastClear } from './DiskPlate';
import { useCleanupPlan } from './use-cleanup-plan';
import { useHeadWords } from './use-head-words';
import { useOthers } from './use-others';
import { usePlanArrival } from './use-plan-arrival';
import { useSizesAgain } from './use-sizes-again';

const JUST_NOW_MS = 5 * 60_000;

const unread = (worktreeId: string): WorktreeOnDisk => ({ worktreeId, heldBytes: null, nodeModulesBytes: null, wholeProfileBytes: 0, stayingOutputBytes: null, outputStays: null });

function lastClearOf(disk: NonNullable<ReturnType<typeof diskNow>>): LastClear | null {
  const { lastClear } = disk;
  const sizeGb = lastClear && 'gainedBytes' in lastClear.ending ? gainedGb(lastClear.ending.gainedBytes) : 0;
  return lastClear && sizeGb > 0 ? { atMs: Date.parse(lastClear.endedAt), sizeGb } : null;
}

function RuleCard({ run, freeGb, nowMs }: { run: DiskRun; freeGb: number; nowMs: number }) {
  const t = useTranslations('thisComputer.cleanUp');
  const disk = diskNow(run);
  if (!disk?.rule) return null;
  const { keepsFree } = disk.rule;
  const moreGb = keepsFree === null ? 0 : freeGb - amountGb(keepsFree);
  return (
    <Card label={t('auto.title')} aside={moreGb > 0 ? t('auto.at', { size: moreGb }) : undefined}>
      <DiskRuleChoice disk={disk} isRefused={run.isRuleRefused} nowMs={nowMs} />
      <FactList facts={[
        { name: t('auto.free'), value: t('gb', { size: freeGb }) },
        { name: t('auto.order'), value: t('auto.orderValue') },
        { name: t('auto.where'), value: t('auto.whereValue') },
        { name: t('auto.open'), value: t('auto.openValue') },
      ]} />
    </Card>
  );
}

/** What can go from this computer's disk and what stays, with the one press that takes it. */
export function CleanUpTab({ monitor }: { monitor: Monitor }) {
  const { root, visible, worktrees, load, nowMs } = monitor;
  const t = useTranslations('thisComputer');
  const cleanupWords = useTranslations('workStatus.cleanup');
  const failure = useFailureLookup();
  const isReduced = usePrefersReducedMotion();
  const page = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const box = useBox(list);
  const { run, isElsewhere, hasFoundMore, planChanges } = useCleanUpRun(root);
  const cleanup = useCleanup();
  const isRunning = run !== null && run.phase !== 'ended';
  const wanted = sizesWanted(isRunning ? null : run);
  const disk = useDiskRun(root, visible, run && !wanted.isOwn ? 'space' : 'worktrees');
  const others = useOthers(root, isRunning, wanted.others, (other) => takeOtherSize(other.path, other.size.kind === 'measured' ? (clearableOthers([other])[0] ?? null) : 'unread'));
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
  // The disk answers in a moment, and asked before that the plan would be judged twice.
  const { isAnswered, plan: told, fetch, fetchPlan } = useCleanupPlan(root, visible && run === null && disk.isAnswered, madeOf);
  const held = isUntold ? worktrees.map(({ id }) => unread(id)) : disk.worktrees;
  // One made or put back since what they hold was read has no size there yet.
  const unreadIds = run || disk.worktrees === null ? '' : worktrees.filter(({ id, missing }) => !missing && !disk.worktrees!.some(({ worktreeId }) => worktreeId === id)).map(({ id }) => id).join('\n');
  useEffect(() => { if (unreadIds !== '') rereadWorktrees(); }, [unreadIds]);
  const now = cleanUpRowsOf({ worktrees, held, plan: told, servers: stops.servers ?? [], others: isUntold ? [] : clearableOthers(others.repositories), readingId: disk.worktreesReadingId });
  // A cache that could not be judged is read again by itself, until the first press: from there each reading has its own reason.
  const [pressedIn, setPressedIn] = useState<string | null>(null);
  const hasUntold = disk.worktrees?.some(({ worktreeId, outputStays }) => outputStays === 'untold' && !now.merged.some(({ id }) => id === worktreeId)) ?? false;
  const isAtRest = run === null && !isElsewhere && !isCleanupBusy(cleanup) && offered?.clearing === null && !offered.isMeasuring && !others.isMeasuring;
  const isAskedOfServer = stops.servers?.some((line) => { const { asked, isStopping } = stops.standingOf(line); return asked !== null || isStopping; }) ?? false;
  useSizesAgain(root, visible && hasUntold && isAtRest && pressedIn !== root && !isAskedOfServer);
  const areOwnRead = wanted.isOwn && disk.worktrees !== null;
  const takeOwn = useEffectEvent(() => takeOwnSizes(now));
  useEffect(() => { if (areOwnRead) takeOwn(); }, [areOwnRead]);
  const arrival = usePlanArrival({ areSizesKnown: run !== null || held !== null, isPlanTold: run !== null || isAnswered });
  const isMeasuring = run === null && arrival.isCounted;
  const rows = run?.rows ?? (isMeasuring ? waitingRowsOf(now, { order: worktrees.map(({ id }) => id), counted: offered?.counted ?? [], isPlanTold: told !== null }) : now);
  const ownCleanup = run?.removal ?? null;
  const plan = ownCleanup?.plan ?? told;

  const state = headerStateOf({ isAnswered: disk.isAnswered, isMeasuring, rows, run, isElsewhere, cleanup, clearing: offered?.clearing ?? null, isRuleOn: offered?.rule?.keepsFree != null, hasFoundMore, root, hasOrigin: told !== null && told.fetch !== 'no-remote', fetch });
  const { base } = basesOf(plan);
  const removalFailure = ownCleanup?.phase === 'failed' ? (failure(ownCleanup.failure ?? '') ?? cleanupWords('failed')) : null;
  const words = useHeadWords(base, removalFailure)(state);
  const isTold = state.kind === 'working' || state.kind === 'ended' || state.kind === 'stopping' || (state.kind === 'ready' && state.hasFoundMore);
  const hasFetchFailed = (state.kind === 'ready' || state.kind === 'nothing') && state.hasFetchFailed;
  const announced = isTold && words ? [words.title, ...words.lines].map((line) => line.replace(/[.。]$/, '')).join('. ') : hasFetchFailed ? t('cleanUp.fetchFailed') : stops.announced;

  const figures = offered && diskFiguresOf(offered);
  const freeGb = isRunning && offered && run.freeBytes !== null ? diskFiguresOf({ ...offered, freeBytes: run.freeBytes }).freeGb : (figures?.freeGb ?? 0);
  const freeAtPressGb = run && offered && run.freeBeforeBytes !== null ? diskFiguresOf({ ...offered, freeBytes: run.freeBeforeBytes }).freeGb : freeGb;
  const parts = [
    ...rows.merged.map((row) => diskPart(row, mergedStanding(row, ownCleanup))),
    ...[...rows.cache, ...rows.others].map((row) => diskPart(row, cacheStanding(row, run?.turns.get(row.id)))),
  ];
  const shares: DiskShares | null = figures && {
    totalGb: figures.totalGb, freeGb, usedGb: staysGbOf(parts, { totalGb: figures.totalGb, freeGb, freeAtPressGb, isRunning }),
    goesGb: parts.reduce((sum, { wholeGb }) => sum + wholeGb, 0), goesLeftGb: parts.reduce((sum, { leftGb }) => sum + leftGb, 0),
  };

  const canPutBack = 'canPutBack' in state && state.canPutBack;
  const putBack = () => void putBackRemoved();
  const isOwnBack = run !== null && cleanup === ownCleanup;
  const isWhyInHead = removalFailure !== null && words?.lines.includes(removalFailure);
  const isKnown = disk.isAnswered && worktrees.length > 0;
  const width = box?.width ?? 0;
  const hasPress = run !== null || state.kind === 'ready';
  // What stands over the rule, which slides down for it.
  const hasNews = hasPress || canPutBack;
  const isAsking = state.kind === 'ready' || state.kind === 'nothing';
  const measured = others.repositories.flatMap(({ size }) => (size.kind === 'measured' ? [size.atMs] : []));
  const isFresh = !others.isMeasuring && measured.length > 0 && measured.every((atMs) => nowMs - atMs < JUST_NOW_MS);
  const plate = disk.isAnswered ? <DiskPlate shares={shares} last={run === null && offered ? lastClearOf(offered) : null} width={width} /> : null;
  return (
    <div ref={page} data-testid="computer-clean-up" data-state={state.kind} className="flex min-h-0 flex-1 flex-col">
      <h2 tabIndex={-1} data-ports-heading className="sr-only">{t('view.cleanUp')}</h2>
      <Panes listRef={list} listLabel={t('view.cleanUp')} areaLabel={t('cleanUp.details')}
        list={width === 0 ? null : isKnown ? (
          <CleanUpList disk={plate} rows={rows} others={others} width={width} isDiskTold={!isUntold} isMeasuring={isMeasuring} hasArrived={arrival.hasArrived} isCounting={isMeasuring && held === null && rows.kept.some(({ bytes }) => bytes === undefined)} plan={plan} run={run} cleanup={ownCleanup} stops={run ? null : stops} isJustMeasured={isFresh && run === null} />
        ) : <>{plate}<Box tone="raised" rows={1} heights={{ least: 40, most: 56 }}><li className={`flex flex-1 items-center px-5 ${QUIET}`}>{t('cleanUp.checking', { base })}</li></Box></>}
        area={(
          <CleanUpArea state={state} words={words} actions={{
            press: () => {
              setPressedIn(root);
              void pressCleanUp(root, rows, offered?.freeBytes ?? null);
            },
            again: () => void pressAgain(),
            stop: () => void pressStop(),
          }}>
            {hasPress ? <div className={cn('flex-none', arrival.hasArrived && 'clean-up-card-in')}><PressCard rows={rows} run={run} cleanup={ownCleanup} plan={plan} nowMs={nowMs} failure={isWhyInHead ? null : removalFailure} onPutBack={isOwnBack && canPutBack ? putBack : null} /></div> : null}
            {!isOwnBack && canPutBack ? <PutBackCard cleanup={cleanup} onPutBack={putBack} /> : null}
            <motion.div layout={isReduced ? false : 'position'} layoutDependency={hasNews} transition={MOTION.settle} className="flex-none">
              <RuleCard run={disk} freeGb={freeGb} nowMs={nowMs} />
            </motion.div>
            {isAsking ? <MoreCard state={state} others={isUntold || others.repositories.length === 0 ? null : others} base={base} isFresh={isFresh} onFetch={() => void fetchPlan()} /> : null}
            {isMeasuring ? null : <div className={cn('flex-none empty:hidden', arrival.hasArrived && 'clean-up-card-in')}><LaterCard kept={rows.kept} plan={plan} /></div>}
          </CleanUpArea>
        )} />
      <LiveAnnouncer message={announced} />
      <CleanupSeat />
    </div>
  );
}
