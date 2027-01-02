import { useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useRowGlide } from '@/shared/lib/list-rows/use-row-glide';
import { useScreenEscape } from '@/shared/lib/overlays/escape-layers';
import { useTimeout } from '@/shared/lib/scheduling/use-timeout';
import type { LoadRead } from '@/shared/lib/work-status/tauri-work-status';
import { Button } from '@/shared/ui';
import { factsOf, sumOf, useCheckRecord, useFrozen, useRoundAge, useShownReading, useToldFacts, type DiskRun, type Monitor, type SessionFacts } from '@/widgets/work-monitor';

import type { Chart } from '../../model/chart-choice';
import { DEED_ROW, deedRoom, endedLately, heaviestGb, holdGlance, NOTHING_HELD, OVER_THE_ROWS, programRoom, sessionGroupsOf, sessionsAlone, SYSTEM } from '../../model/glance';
import { glanceSizesOf } from '../../model/glance-sizes';
import { BOX_PADDING } from '../../model/heights';
import { leadsPast } from '../../model/lane-words';
import { momentAt, windowOf } from '../../model/record';
import { lastDeedsOf, storyOf, usesAt } from '../../model/story';
import { useBox, useBoxOf } from '../chart/Drawing';
import { MomentCard } from '../chart/MomentCard';
import { CHART_HEIGHT } from '../chart/paint-chart';
import { TimeChart } from '../chart/TimeChart';
import { AreaHead } from '../frame/AreaParts';
import { Box, rowClass, Strip } from '../frame/Box';
import { Panes } from '../frame/Panes';
import { useServersEnded } from '../ports/use-repository-ports';
import { FigureHeads } from './cells';
import { HappenedArea } from './HappenedArea';
import { SessionArea } from './SessionArea';
import { EndedBox, SessionBox } from './SessionRows';
import { SunkRows } from './SunkRows';
import { TopBox } from './TopBox';

const CHART_TOP = 14;
/** A block begins this far over the middle of its row. */
const BLOCK_UP = 11;
/** What only tells that it reads is not shown for less. */
const READING_AFTER_MS = 200;
/** The words of the axis stand between the chart and the foot of its box; no line runs through them. */
const AXIS_WORDS = [CHART_TOP + CHART_HEIGHT, OVER_THE_ROWS] as const;
const DASHED = 'repeating-linear-gradient(to bottom, var(--color-text-primary) 0 3px, transparent 3px 6px)';

const isCoreless = (sample: LoadRead | null) => sample !== null && (sample.mac?.cpuCores ?? null) === null;

function LeftAge({ readAtMs, nowMs }: { readAtMs: number; nowMs: number }) {
  const own = useTranslations('thisComputer');
  return <span data-testid="computer-left-age" className="text-[color:var(--color-text-primary)]">{own('readAgo', { age: useRoundAge(readAtMs, nowMs) })}</span>;
}

/** Before there is anything to name. */
function Reading() {
  const t = useTranslations('workStatus.resources');
  const own = useTranslations('thisComputer');
  const [isShown, setShown] = useState(false);
  useTimeout(() => setShown(true), isShown ? null : { after: READING_AFTER_MS });
  if (!isShown) return null;
  return (
    <>
      <Strip label={own('sessions')} />
      <Box tone="raised" rows={1} heights={{ least: 40, most: 56 }}>
        <li className={cn(rowClass(), 'flex items-center px-5 text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]')}><span role="status" data-testid="computer-reading">{t('reading')}</span></li>
      </Box>
    </>
  );
}

function useListWidth() {
  const inside = useRef<HTMLDivElement>(null);
  const width = useBox(inside)?.width ?? 0;
  return { inside, width, ...glanceSizesOf(width) };
}

const List = ({ inside, isBarsOnly, onPointed, children }: { inside: React.RefObject<HTMLDivElement | null>; isBarsOnly: boolean; onPointed?: (isPointed: boolean) => void; children: ReactNode }) => (
  <div ref={inside} data-testid="computer-overview" data-bars-only={isBarsOnly || undefined} className="relative flex flex-auto flex-col" onPointerEnter={() => onPointed?.(true)} onPointerLeave={() => onPointed?.(false)}>{children}</div>
);

/** The page before it is known which folder it reads by: what is known already, in its place. */
export function OverviewToCome({ minutes }: { minutes: 5 | 15 }) {
  const own = useTranslations('thisComputer');
  const told = useToldFacts();
  const { inside, track, isBarsOnly } = useListWidth();
  return (
    <Panes listLabel={own('glance.list')} areaLabel={own('glance.details')} area={<AreaHead title={own('glance.happened', { minutes })} />}
      list={<List inside={inside} isBarsOnly={isBarsOnly}><TopBox facts={told} nowMs={0} track={track} disk={null} onCleanUp={null} /><Reading /></List>} />
  );
}

interface OverviewProps {
  monitor: Monitor;
  disk: DiskRun;
  chart: Chart;
  /** Every program Rust named has a row, and not only the heaviest. */
  showsAll: boolean;
  onShowAll: (showsAll: boolean) => void;
  onPort: (port: number) => void;
  onCleanUp: () => void;
  onWork: () => void;
  onChecks: () => void;
}

/** This computer now and in its last minutes: how much is taken, by whom, and what each session did. */
export function Overview({ monitor, disk, chart, showsAll, onShowAll, onPort, onCleanUp, onWork, onChecks }: OverviewProps) {
  const t = useTranslations('workStatus');
  const own = useTranslations('thisComputer');
  const { load, nowMs, go, selected } = monitor;
  const { unit, span } = chart;
  const checks = useCheckRecord(monitor.root);
  const { shown, latest, withCores, isStale, leftReadAtMs } = useShownReading(monitor);
  const told = useToldFacts();
  const chosen = selected?.key ?? null;
  const isOff = !monitor.switches.load || load.status === 'off';
  const canOpen = leftReadAtMs === null;

  const list = useRef<HTMLDivElement>(null);
  const height = useBox(list)?.height ?? 0;
  const { inside, isFolded, isBarsOnly, track, timeFrom, timeWidth, width } = useListWidth();
  const [firstRow, setFirstRow] = useState<HTMLLIElement | null>(null);
  const rowsBox = useBoxOf(firstRow?.parentElement ?? null)?.height ?? 0;
  const rowsTop = OVER_THE_ROWS + (useBoxOf(firstRow?.parentElement?.previousElementSibling as HTMLElement | null)?.height ?? 0);
  const [isPointed, setPointed] = useState(false);
  const [lit, setLit] = useState<string | null>(null);
  const [isQuietOpen, setQuietOpen] = useState(false);
  const [areAgentsOpen, setAgentsOpen] = useState(false);

  const facts = useMemo(() => shown && !isOff ? factsOf(shown.sample, shown.sessions) : null, [shown, isOff]);
  const before = useMemo(() => (shown && withCores && isCoreless(shown.sample) ? factsOf(withCores, shown.sessions) : null), [shown, withCores]);
  const alone = useMemo(() => sessionsAlone(monitor.sessions.filter(({ endedAtMs }) => endedAtMs === null)), [monitor.sessions]);
  const groups = sessionGroupsOf(facts?.sessions ?? alone, nowMs, chosen, checks);
  const [held, setHeld] = useState(NOTHING_HELD);
  const now = facts ? holdGlance(held, facts, programRoom(height, groups.active.length + (groups.quiet.length > 0 ? 1 : 0), Math.min(facts.agents.length, 6))) : held;
  if (now !== held) setHeld(now);

  // Sessions have a bar only where they have no lane, and share the scale there.
  const mostGb = facts ? Math.max(heaviestGb(facts, now), ...(isBarsOnly ? [...groups.active.map(({ uses }) => uses?.gb ?? 0), sumOf(groups.quiet.map(({ uses }) => uses), facts).gb] : [])) : 0;

  // By memory; while the pointer is on the list no row leaves its place.
  const gbOf = new Map([...(facts ? [[SYSTEM, facts.system.gb] as const] : []), ...(facts?.programs ?? []).map(({ key, uses }) => [key, uses.gb] as const)]);
  const ranked = [SYSTEM, ...now.standing, ...(showsAll ? now.others : [])].filter((key) => gbOf.has(key)).toSorted((a, b) => gbOf.get(b)! - gbOf.get(a)!);
  const [order, setOrder] = useState<readonly string[]>([]);
  const arranged = isPointed ? [...order.filter((key) => ranked.includes(key)), ...ranked.filter((key) => !order.includes(key))] : ranked;
  if (arranged.join('\0') !== order.join('\0')) setOrder(arranged);
  useRowGlide(inside, [...groups.active.map(({ session }) => session.key), '|', ...arranged].join('\0'));

  const [pointedMs, setPointedMs] = useState<number | null>(null);
  const [askedMs, setHeldMs] = useState(chart.at);
  // Without a chart nothing shows a moment, so none is held.
  const heldMs = isBarsOnly ? null : askedMs;
  const [openedAt, setOpenedAt] = useState(chart.at);
  if (openedAt !== chart.at) {
    setOpenedAt(chart.at);
    if (chart.at !== null) setHeldMs(chart.at);
  }
  const hold = (atMs: number | null) => {
    setHeldMs(atMs);
    // Let go, the moment leaves the address too, or a return would hold it again.
    if (atMs === null && chart.at !== null) chart.choose({ at: null });
  };
  // Time stands still under the crosshair.
  const [frozen] = useFrozen(monitor, pointedMs !== null || heldMs !== null);
  const { fromMs, toMs } = windowOf(frozen.load.history, frozen.nowMs, span);
  const { sessions, activity, trail: { hands }, load: { history, sample } } = frozen;
  const ports = sample?.ports ?? null;
  const endedRead = useServersEnded(monitor.root, latest, monitor.visible && !isOff && latest !== null);
  const [endedServers, setEndedServers] = useState(endedRead);
  // Another list at each render: the story is made again only for another server.
  if (endedRead.map(({ key }) => key).join() !== endedServers.map(({ key }) => key).join()) setEndedServers(endedRead);
  const story = useMemo(() => storyOf({ sessions, activity, hands, checks, history, ports, endedServers }, unit, { fromMs, toMs }), [sessions, activity, hands, checks, history, ports, endedServers, unit, fromMs, toMs]);
  const lastDeeds = useMemo(() => (isOff ? lastDeedsOf({ sessions, activity, hands, checks }, { fromMs, toMs }, DEED_ROW.most) : null), [isOff, sessions, activity, hands, checks, fromMs, toMs]);
  const { moments, high } = story;
  // A moment this history does not hold, as after a reload, is let go.
  if (heldMs !== null && moments.length > 0 && momentAt(moments, heldMs) === null) setHeldMs(null);
  const moment = momentAt(moments, pointedMs) ?? momentAt(moments, heldMs);

  const openAt = (session: string, atMs: number) => {
    chart.choose({ session, at: isBarsOnly ? null : atMs });
    if (!isBarsOnly) setHeldMs(atMs);
  };
  const close = () => {
    go.select(null);
    list.current?.querySelector<HTMLElement>(`[data-session-row="${chosen}"]`)?.focus();
  };
  useScreenEscape(selected !== null || showsAll, () => (selected ? close() : onShowAll(false)));

  const hasFailed = !isOff && (load.status === 'failed' || (isStale && leftReadAtMs === null));
  const isDim = !isOff && (hasFailed || load.namesGone || leftReadAtMs !== null);
  // Who has waited longest first; a press on the count goes on from the one that is open.
  const waiting = groups.active.filter(({ session }) => session.agent.group === 'needsYou').map(({ session }) => session).sort((a, b) => (a.agent.ask?.sinceMs ?? Infinity) - (b.agent.ask?.sinceMs ?? Infinity) || a.number - b.number);
  const nextWaiting = waiting[(waiting.findIndex(({ key }) => key === chosen) + 1) % waiting.length];
  const ended = endedLately(monitor.sessions);
  const queued = groups.active.reduce((sum, { session }) => sum + (checks.get(session.key)?.running.filter(({ isWaiting }) => isWaiting).length ?? 0), 0);
  // With the reading off no program takes the room of the list, so the sessions say what they did last; those that did nothing stand first.
  const isTelling = ({ session }: SessionFacts) => lastDeeds?.has(session.key) ?? false;
  const telling = groups.active.filter(isTelling);
  const deedsEach = deedRoom(height, telling.length, groups.active.length - telling.length + (groups.quiet.length > 0 ? 1 : 0) + (isQuietOpen ? groups.quiet.length : 0), ended.length);
  const deeds = new Map(deedsEach === 0 ? [] : telling.map(({ session: { key } }) => [key, lastDeeds!.get(key)!.slice(0, deedsEach)] as const));
  const rows = deeds.size === 0 ? groups : { ...groups, active: [...groups.active.filter((each) => !isTelling(each)), ...telling] };
  const openInWork = (session: string) => go.openTab('sessions', { session });
  const hasRows = facts !== null || isOff || hasFailed;
  const count = groups.active.length + groups.quiet.length;

  const x = (atMs: number) => timeFrom + (timeWidth * (atMs - fromMs)) / (toMs - fromMs);
  const rowsShown = groups.active.length + (groups.quiet.length > 0 ? 1 : 0) + (isQuietOpen ? groups.quiet.length : 0);
  const rowHeight = (rowsBox - 2 * BOX_PADDING) / Math.max(1, rowsShown);
  const holderAt = groups.active.findIndex(({ session }) => session.key === high?.holder?.key);
  const highTo = high !== null && holderAt !== -1 && rowsBox > 0 && leadsPast(groups.active.slice(0, holderAt).map(({ session }) => story.lanes.get(session.key)), high.moment.atMs, story.window, timeWidth) ? rowsTop + BOX_PADDING + rowHeight * (holderAt + 0.5) - BLOCK_UP : CHART_TOP + CHART_HEIGHT;
  const line = (atMs: number, to: number, testId: string, background: string) => (
    <span aria-hidden data-testid={testId} className="pointer-events-none absolute w-px opacity-50" style={{ left: x(atMs), top: CHART_TOP, height: to - CHART_TOP }}>
      {[[CHART_TOP, AXIS_WORDS[0]], [AXIS_WORDS[1], to]].map(([from, until]) => <i key={from} className="absolute inset-x-0" style={{ top: from! - CHART_TOP, height: Math.max(0, until! - from!), background }} />)}
    </span>
  );

  return (
    <Panes listRef={list} listLabel={own('glance.list')} areaLabel={own('glance.details')}
      list={(
        <List inside={inside} isBarsOnly={isBarsOnly} onPointed={setPointed}>
          <TopBox facts={facts ?? told} before={before} nowMs={nowMs} track={track} isOff={isOff} isStale={isDim} chosen={chosen} checks={checks} lit={lit} disk={disk} onCleanUp={onCleanUp}>
            {isOff || timeWidth === 0 ? null : (
              <div className="absolute top-0" style={{ left: timeFrom }}>
                <TimeChart story={story} unit={unit} minutes={span} width={timeWidth} isStale={isDim} chosen={chosen} recordedFromMs={history.startedAtMs} usesRead={monitor.switches.list} crosshair={{ shown: moment, heldMs, onPoint: setPointedMs, onHold: hold }} />
              </div>
            )}
          </TopBox>
          {!hasRows ? <Reading /> : (
            <>
              <Strip label={own('sessions')} count={count}
                note={hasFailed ? <span role="status" className="text-[color:var(--color-danger-text)]">{t('tower.failed')}</span>
                  : leftReadAtMs !== null ? <LeftAge readAtMs={leftReadAtMs} nowMs={nowMs} />
                  : count === 0 ? undefined : (
                    <span className="flex items-center gap-2">
                      {nextWaiting ? <Button size="xs" variant="fill" data-testid="computer-waiting" disabled={!canOpen} onClick={() => go.select(nextWaiting.key)} className="text-[color:var(--color-status-warning)]">{own('glance.waiting', { count: waiting.length })}</Button>
                        : queued === 0 ? <span data-testid="computer-waiting">{own('glance.noneWaiting')}</span> : null}
                      {queued === 0 ? null : <Button size="xs" variant="fill" data-testid="computer-queued" onClick={onChecks}>{own('glance.queued', { count: queued })}</Button>}
                    </span>
                  )}>
                {isOff || hasFailed || count === 0 ? null : <FigureHeads />}
              </Strip>
              <SessionBox groups={rows} checks={checks} facts={facts} isFolded={isFolded} deeds={deeds} isStale={isDim} mostGb={isBarsOnly ? mostGb : null} story={story} laneWidth={timeWidth} nowMs={nowMs} chosen={chosen} canOpen={canOpen} isQuietOpen={isQuietOpen}
                onQuiet={() => setQuietOpen(!isQuietOpen)} onOpen={go.select} onLight={setLit} onBlock={openAt} onWork={onWork} firstRow={setFirstRow} />
              {isOff ? <EndedBox sessions={ended} nowMs={nowMs} onOpen={openInWork} /> : null}
            </>
          )}
          {facts === null ? null : (
            <SunkRows facts={facts} most={mostGb} needsHeads={count === 0 || hasFailed} order={arranged} ports={shown?.sample.ports ?? null} areAgentsOpen={areAgentsOpen} onAgents={() => setAgentsOpen(!areAgentsOpen)}
              showsAll={showsAll} onAll={() => onShowAll(!showsAll)} onLight={setLit} />
          )}
          {isOff || isBarsOnly || moment !== null || high === null ? null : line(high.moment.atMs, highTo, 'computer-high-line', DASHED)}
          {isOff || moment === null ? null : (
            <>
              {line(moment.atMs, rowsTop + rowsBox, 'computer-crosshair', 'var(--color-text-primary)')}
              <MomentCard moment={moment} unit={unit} sessions={sessions} toolUses={monitor.switches.list ? usesAt(sessions, moment.atMs) : null} x={x(moment.atMs)} from={timeFrom - 200} to={width} top={CHART_TOP + 8} />
            </>
          )}
        </List>
      )}
      area={(
        <div key={chosen ?? ''} className="motion-swap-in flex min-h-0 flex-1 flex-col">
          {selected
            ? <SessionArea monitor={monitor} checks={checks} session={selected} unit={unit} of={(facts?.sessions ?? alone).find(({ session }) => session.key === chosen) ?? null} nowMs={nowMs} onClose={close} onOpen={() => openInWork(selected.key)} />
            : hasRows ? <HappenedArea story={story} unit={unit} minutes={span} nowMs={frozen.nowMs} ended={isOff || alone.length > 0 ? [] : ended} onSession={openAt} onMoment={isBarsOnly ? null : hold} onPort={onPort} onOpen={openInWork} />
              : <AreaHead title={own('glance.happened', { minutes: span })} />}
        </div>
      )} />
  );
}
