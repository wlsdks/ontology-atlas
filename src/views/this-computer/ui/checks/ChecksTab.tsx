import { useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useRowGlide } from '@/shared/lib/list-rows/use-row-glide';
import { useScreenEscape } from '@/shared/lib/overlays/escape-layers';
import { writeLoadRead } from '@/shared/lib/preferences/work-status-preferences';
import { useTimeout } from '@/shared/lib/scheduling/use-timeout';
import { writeStepsRead } from '@/shared/lib/work-status/use-steps-read';
import { Button } from '@/shared/ui';
import { factsOf, useCheckRecord, useLastSamples, useRoundAge, USES_FROM, type Monitor } from '@/widgets/work-monitor';

import { topOf } from '../../model/check-curve';
import { beganOf, checkBoardOf, FRESH_MS, isEnded, isIdle, lastTimeOf, ranMs, waitScale, waitsFrom, type Ended, type Runs } from '../../model/checks';
import { clockMinute } from '../../model/clock';
import { sessionsAlone } from '../../model/glance';
import { AreaHead } from '../frame/AreaParts';
import { Box, rowClass, Strip, type RowHeights } from '../frame/Box';
import { Panes } from '../frame/Panes';
import { useTookWords } from '../frame/SessionFeed';
import { EMPHASIS } from '../overview/cells';
import { useSince } from '../overview/SessionRows';
import { CheckArea } from './CheckArea';
import { CpuCurve, WaitBar, WaitHead } from './CheckLanes';
import { ChangedFiles, CheckRow, EndedAt, Outcome, Says, SessionNow } from './CheckRows';

/** One curve has more room than several. */
const CURVE_HEIGHT = { one: 128, several: 86 };
const AROUND_CURVE: RowHeights = { least: 18, most: 26 };
const HEIGHTS = { look: { least: 52, most: 58 }, waiting: { least: 50, most: 58 }, rest: { least: 44, most: 50 }, said: { least: 56, most: 64 }, off: { least: 72, most: 72 } } satisfies Record<string, RowHeights>;
/** What only tells that it reads is not shown for less. */
const READING_AFTER_MS = 200;
const CALM = 'text-body-lg leading-body-lg text-[color:var(--color-text-primary)] @max-[860px]/list:text-body';

const HeadWord = ({ area, children }: { area: 'time' | 'lane' | 'says'; children: ReactNode }) => <span className={cn('whitespace-nowrap', area === 'time' ? 'justify-self-end [grid-area:time]' : area === 'lane' ? 'pl-2 [grid-area:lane]' : '[grid-area:lane]')}>{children}</span>;

function SaidRow({ children, press }: { children: ReactNode; press?: { label: string; onPress: () => void } }) {
  return (
    <Box tone="raised" rows={1} heights={HEIGHTS.said} testId="checks-said">
      <li className={cn(rowClass(), 'flex items-center justify-between gap-4 px-5 text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]')}>
        <span>{children}</span>
        {press ? <Button size="sm" variant="fill" onClick={press.onPress}>{press.label}</Button> : null}
      </li>
    </Box>
  );
}

/** The places of what is being read, and no figure that nobody knows. */
function Reading() {
  const t = useTranslations('workStatus.resources');
  const own = useTranslations('thisComputer.checks');
  const [isShown, setShown] = useState(false);
  useTimeout(() => setShown(true), isShown ? null : { after: READING_AFTER_MS });
  if (!isShown) return null;
  const ghost = 'h-3 rounded-micro bg-[color:var(--color-overlay-2)]';
  return (
    <>
      <Strip label={own('running')} note={<span role="status" data-testid="checks-reading">{t('reading')}</span>} />
      {[1, 4].map((rows) => (
        <div key={rows} aria-hidden className="contents">
          {rows === 1 ? null : <Strip label="" />}
          <Box tone="raised" rows={rows} heights={rows === 1 ? { least: CURVE_HEIGHT.one + AROUND_CURVE.least, most: CURVE_HEIGHT.one + AROUND_CURVE.most } : HEIGHTS.waiting}>
            {Array.from({ length: rows }, (_, index) => (
              <li key={index} className={rowClass()}>
                <div className="check-columns h-full">
                  <span className="size-5 rounded-chip bg-[color:var(--color-overlay-2)] [grid-area:sign]" />
                  <span className={cn(ghost, 'mr-10 [grid-area:name]')} />
                  <span className={cn(ghost, 'mr-8 [grid-area:kind] @max-[860px]/list:hidden')} />
                  <span className="rounded-chip bg-[color:var(--color-canvas)] [grid-area:lane]" style={{ height: rows === 1 ? CURVE_HEIGHT.one : 28 }} />
                </div>
              </li>
            ))}
          </Box>
        </div>
      ))}
    </>
  );
}

/** Whose checks run, who waits for a turn, and whose last result no longer holds. */
export function ChecksTab({ monitor }: { monitor: Monitor }) {
  const t = useTranslations('workStatus');
  const own = useTranslations('thisComputer');
  const words = useTranslations('thisComputer.checks');
  const since = useSince();
  const took = useTookWords();
  const { load, trail, switches, go, activity, root } = monitor;
  const checks = useCheckRecord(root);
  const { latest, isStale, readAtMs } = useLastSamples(monitor);
  const list = useRef<HTMLDivElement>(null);

  const alive = useMemo(() => monitor.sessions.filter(({ endedAtMs }) => endedAtMs === null), [monitor.sessions]);
  const sessions = useMemo(() => (latest && factsOf(latest, alive)?.sessions) ?? sessionsAlone(alive), [latest, alive]);
  const isOff = !switches.steps || !switches.list || trail.status === 'off' || trail.status === 'unsupported';
  const isLoadOff = !switches.load || load.status === 'off';
  const seenAtMs = Math.max(0, ...sessions.map(({ session }) => checks.get(session.key)?.seenToMs ?? 0));
  const isPending = trail.status !== 'read' || (!isLoadOff && load.status === 'pending');
  const hasFailed = !isOff && !isLoadOff && (load.status === 'failed' || (isStale && load.status === 'read'));
  const isReading = !isOff && seenAtMs === 0 && (isPending || monitor.reading);
  const isDim = !isOff && !isReading && seenAtMs > 0 && (isPending || hasFailed);
  const seenMs = Math.min(hasFailed && readAtMs > 0 ? readAtMs : seenAtMs || monitor.nowMs, monitor.nowMs);
  const age = useRoundAge(seenMs, monitor.nowMs);
  // Figures that are not read anew stand still; only their age goes on.
  const nowMs = isDim ? seenMs : monitor.nowMs;
  const board = useMemo(() => checkBoardOf(sessions, checks, activity, nowMs), [sessions, checks, activity, nowMs]);
  const { look, running, waiting, front, heldFromMs, changed, same, none } = board;


  const rows: readonly (Runs | Ended)[] = [...look, ...running, ...waiting, ...changed, ...same];
  const chosenKey = monitor.selected?.key ?? null;
  const open = chosenKey === null ? undefined : (rows.find(({ of }) => of.session.key === chosenKey) ?? none.find(({ session }) => session.key === chosenKey));
  const shown = open ?? rows[0] ?? none[0];
  const press = (key: string) => go.select(key === chosenKey ? null : key);
  const close = () => {
    go.select(null);
    list.current?.querySelector<HTMLElement>(`[data-check-row="${chosenKey}"]`)?.focus();
  };
  useScreenEscape(open !== undefined, close);

  const stopKey = open ? chosenKey : ((shown && ('check' in shown ? shown.of : shown).session.key) ?? null);
  const common = (session: string, glide = session) => ({ glide, isDim, isOpen: open !== undefined && session === chosenKey, isStop: session === stopKey, onOpen: press });
  // One session has nobody to stand beside: its earlier checks say more.
  const alone = sessions.length === 1 ? checks.get(sessions[0]!.session.key) : undefined;
  const past = alone && alone.ended.length > 0 ? alone.ended : null;
  const liveCount = new Map<string, number>();
  const glideOf = ({ of: { session }, check }: Runs | Ended) => {
    const nth = liveCount.get(session.key) ?? 0;
    liveCount.set(session.key, nth + 1);
    return nth === 0 ? session.key : `${session.key}:${check.key}`;
  };
  const glides = new Map(rows.map((row) => [row, glideOf(row)]));
  useRowGlide(list, [look, running, waiting, changed, same].map((each) => each.map((row) => glides.get(row)).join('\0')).join('|'), { acrossBoxes: 'var(--computer-card)' });

  const timeFor = (fromMs: number) => t('age.for', { age: since(fromMs, nowMs) });
  const coresOf = (check: Runs['check']) => {
    const { cores } = check;
    const ranForMs = nowMs - beganOf(check);
    if (isLoadOff) return null;
    if (cores === null) return ranForMs < FRESH_MS * 2 ? words('measuring') : null;
    if (cores < USES_FROM && ranForMs < FRESH_MS) return words('measuring');
    return <span className={cn('text-body-lg leading-body-lg', isIdle(check, nowMs) ? 'text-[color:var(--color-status-warning)]' : 'text-[color:var(--color-text-primary)]')}>{words('cores', { value: cores.toFixed(1) })}</span>;
  };
  const coreCount = latest?.mac?.coreCount ?? null;
  const top = topOf(running.map(({ check }) => check.curve));
  const curveHeight = running.length > 1 ? CURVE_HEIGHT.several : CURVE_HEIGHT.one;
  const scale = waitScale(waiting.length === 0 ? 0 : nowMs - waitsFrom(waiting[0]!.check));
  const isFrontUnknown = front === 'unknown' && running.length === 0;
  const isNothing = running.length === 0 && !look.some((row) => !isEnded(row)) && waiting.length === 0;

  const status = isReading || isOff ? undefined
    : hasFailed ? <span role="status" data-testid="checks-stale" className="text-[color:var(--color-status-warning)]">{words('stale', { age })}</span>
    : isDim ? <span data-testid="checks-stale" className="text-[color:var(--color-text-primary)]">{own('readAgo', { age })}</span> : undefined;
  const runningNote = status ?? (running.length > 1 && coreCount !== null && !isLoadOff ? <span className={CALM}>{words('share', { used: running.reduce((sum, { check }) => sum + (check.cores ?? 0), 0).toFixed(1), total: coreCount })}</span>
    : running.length > 0 && waiting.length === 0 && !isLoadOff ? words('noneWaiting') : undefined);

  const restRow = (row: Ended, children: ReactNode) => (
    <CheckRow key={row.of.session.key} {...common(row.of.session.key, glides.get(row))} group="rest" of={row.of} kind={row.check.kind} testId="check-ended" state={<Outcome outcome={row.check.outcome} />} time={<EndedAt check={row.check} />}>
      <Says>{children}</Says>
    </CheckRow>
  );

  return (
    <Panes listRef={list} listLabel={words('list')} areaLabel={own('glance.details')}
      list={(
        <div data-check-list className="flex flex-auto flex-col [&>:first-child]:!h-6.25 [&>:first-child]:!flex-none">
          {isOff ? <><Strip label={words('running')} /><SaidRow press={switches.steps ? undefined : { label: t('reads.turnOn'), onPress: () => writeStepsRead(true) }}>{words('stepsOff')}</SaidRow></> : isReading ? <Reading /> : (
            <>
              {look.length === 0 ? null : (
                <>
                  <Strip label={words('look')} count={look.length} />
                  <Box tone="raised" rows={look.length} heights={HEIGHTS.look} label={words('look')} testId="checks-look">
                    {look.map((row) => isEnded(row) ? (
                      <CheckRow key={row.of.session.key} {...common(row.of.session.key, glides.get(row))} group="rest" of={row.of} kind={row.check.kind} testId="check-failed" state={<Outcome outcome="failed" />} time={<EndedAt check={row.check} />} isTimeStrong>
                        <Says>{words('restsOnFailure', { age: since(row.of.quietSinceMs!, nowMs) })}</Says>
                      </CheckRow>
                    ) : (
                      <CheckRow key={row.check.key + row.of.session.key} {...common(row.of.session.key, glides.get(row))} group="live" of={row.of} kind={row.check.kind} command={row.check.words} testId="check-idle" state={coresOf(row.check)} time={timeFor(beganOf(row.check))} isTimeStrong>
                        <Says>{words('idle', { age: since(row.check.idleFromMs!, nowMs) })}</Says>
                      </CheckRow>
                    ))}
                  </Box>
                </>
              )}
              {running.length > 0 ? (
                <>
                  <Strip label={words('running')} count={running.length} note={runningNote} columns="check-columns">
                    <HeadWord area="lane">
                      <span className="flex justify-between pr-2"><span className={cn((running.length > 1 || status !== undefined) && '@max-[860px]/list:hidden')}>{running.length === 1 ? words('cpuSince', { time: clockMinute(beganOf(running[0]!.check)) }) : words('cpu')}</span>{isDim ? null : <span className="ml-auto">{own('glance.now')}</span>}</span>
                    </HeadWord>
                  </Strip>
                  <Box tone="raised" rows={running.length} heights={{ least: curveHeight + AROUND_CURVE.least, most: curveHeight + AROUND_CURVE.most }} label={words('running')} testId="checks-running">
                    {running.map((row) => {
                      const { of, check, over } = row;
                      const last = lastTimeOf(check, checks.get(of.session.key));
                      const isLonger = last !== null && nowMs - beganOf(check) > ranMs(last);
                      return (
                        <CheckRow key={check.key + of.session.key} {...common(of.session.key, glides.get(row))} group="live" of={of} kind={check.kind} command={check.words} testId="check-running" state={over ? <span className="motion-swap-in block"><Outcome outcome={over.check.outcome} /></span> : coresOf(check)} isTimeStrong
                          time={(
                            <span className="flex flex-col items-end">
                              {over ? since(0, ranMs(over.check)) : timeFor(beganOf(check))}
                              {last === null || isLonger || over ? null : <span className="text-body font-normal leading-label text-[color:var(--color-text-tertiary)] @max-[860px]/list:hidden">{words('lastShort', { age: since(0, ranMs(last)) })}</span>}
                            </span>
                          )}>
                          <CpuCurve row={row} last={last} top={top} height={curveHeight} nowMs={nowMs} />
                        </CheckRow>
                      );
                    })}
                  </Box>
                </>
              ) : isFrontUnknown ? <><Strip label={words('running')} note={status} /><SaidRow>{words('frontUnknown')}</SaidRow></> : isNothing ? <><Strip label={words('running')} note={status} /><SaidRow>{words('nothing')}</SaidRow></> : null}
              {isLoadOff ? <SaidRow press={{ label: t('reads.turnOn'), onPress: () => writeLoadRead(true) }}>{words('loadOff')}</SaidRow> : null}
              {waiting.length === 0 ? null : (
                <>
                  <Strip label={words('waiting')} count={waiting.length} columns="check-columns"
                    note={isDim ? undefined : heldFromMs === null ? <span data-testid="checks-calm" className={cn(CALM, front !== 'works' && 'text-[color:var(--color-text-secondary)]')}>{words(front === 'works' ? 'calm' : front === 'rests' ? 'rests' : 'startsItself')}</span> : <span role="status" data-testid="checks-held" className={cn(CALM, 'text-[color:var(--color-status-warning)]')}>{words('held', { age: since(heldFromMs, nowMs) })}</span>}>
                    <WaitHead scale={scale} isCrowded={heldFromMs !== null || front === 'rests'} />
                  </Strip>
                  <Box tone="raised" rows={waiting.length} heights={HEIGHTS.waiting} label={words('waiting')} testId="checks-waiting">
                    {waiting.map((row) => (
                      <CheckRow key={row.check.key + row.of.session.key} {...common(row.of.session.key, glides.get(row))} group="live" of={row.of} kind={row.check.kind} command={row.check.words} testId="check-waiting" time={timeFor(waitsFrom(row.check))} isTimeStrong>
                        <WaitBar check={row.check} scale={scale} nowMs={nowMs} />
                      </CheckRow>
                    ))}
                  </Box>
                </>
              )}
              {past ? (
                <>
                  <Strip label={words('past')} columns="check-columns"><HeadWord area="time">{words('endedAt')}</HeadWord><HeadWord area="says">{words('took')}</HeadWord></Strip>
                  <Box tone="sunk" rows={past.length} heights={HEIGHTS.rest} label={words('past')} testId="checks-past">
                    {past.map((check, index) => (
                      <CheckRow key={check.key} {...common(sessions[0]!.session.key, `past:${check.key}`)} isOpen={false} isStop={false} group="rest" of={sessions[0]!} kind={check.kind} command={check.words} isCommandName testId="check-past" state={<Outcome outcome={check.outcome} />} time={<EndedAt check={check} />}>
                        <Says>{took(ranMs(check))}{index === 0 && alone!.edits.size > 0 ? <span className="text-[color:var(--color-text-tertiary)]">{words('changedSince', { count: alone!.edits.size })}</span> : null}</Says>
                      </CheckRow>
                    ))}
                  </Box>
                </>
              ) : (
                <>
                  {changed.length === 0 ? null : (
                    <>
                      <Strip label={words('changed')} count={changed.length} columns="check-columns"><HeadWord area="time">{words('endedAt')}</HeadWord><HeadWord area="says">{words('files')}</HeadWord></Strip>
                      <Box tone="sunk" rows={changed.length} heights={HEIGHTS.rest} label={words('changed')} testId="checks-changed">{changed.map((row) => restRow(row, <ChangedFiles files={row.changed} />))}</Box>
                    </>
                  )}
                  {same.length === 0 ? null : (
                    <>
                      <Strip label={words('same')} count={same.length} columns="check-columns"><HeadWord area="time">{words('endedAt')}</HeadWord><HeadWord area="says">{words('session')}</HeadWord></Strip>
                      <Box tone="sunk" rows={same.length} heights={HEIGHTS.rest} label={words('same')} testId="checks-same">{same.map((row) => restRow(row, <SessionNow of={row.of} nowMs={nowMs} />))}</Box>
                    </>
                  )}
                  {none.length === 0 ? null : (
                    <>
                      <Strip label={words('none')} count={none.length} columns="check-columns"><HeadWord area="says">{words('session')}</HeadWord></Strip>
                      <Box tone="sunk" rows={none.length} heights={HEIGHTS.rest} label={words('none')} testId="checks-none">
                        {none.map((of) => <CheckRow key={of.session.key} {...common(of.session.key)} group="rest" of={of} testId="check-none"><Says><SessionNow of={of} nowMs={nowMs} /></Says></CheckRow>)}
                      </Box>
                    </>
                  )}
                </>
              )}
            </>
          )}
        </div>
      )}
      area={(
        <div key={shown ? ('check' in shown ? shown.of : shown).session.key : ''} className="motion-swap-in flex min-h-0 flex-1 flex-col">
          {shown && !isOff && !isReading
            ? <CheckArea row={shown} monitor={nowMs === monitor.nowMs ? monitor : { ...monitor, nowMs }} checks={checks} board={board} sessions={sessions} isDim={isDim} onClose={open ? close : null} onOpen={() => go.openTab('sessions', { session: ('check' in shown ? shown.of : shown).session.key })} />
            : <AreaHead title={<span className={EMPHASIS}>{words('thisCheck')}</span>} />}
        </div>
      )} />
  );
}
