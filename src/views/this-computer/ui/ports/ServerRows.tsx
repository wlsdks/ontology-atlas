import { useMemo, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { stepAgeOf } from '@/shared/lib/work-status/signals/step-age';
import { hasServerEnded, sessionColour, useAgeWords, useOpenFor, type PortLine, type ServerStanding, type ServerStops } from '@/widgets/work-monitor';

import { sinceOf, timeOf, type EndedServer } from '../../model/ports';
import { textWidth } from '../../model/lane-words';
import { HEIGHTS } from '../../model/ports-room';
import { barOf, laneOf, wordPlace, type Lane, type WordPlace } from '../../model/ports-lane';
import { Box, rowClass, Strip } from '../frame/Box';
import { awayClass, EMPHASIS, FOCUS, PORT_FACE, SaidBox, useRowStop, WorktreeName } from './row-parts';

const WORD_PX = 11.5;
/** A bar narrower than this would become a pill. */
const THIN = 20;
const DAY_MS = 24 * 3_600_000;

/** A server that got its one signal is not offered another while the row says what came of it. */
export const offersStop = ({ server, isStopping, outcome }: ServerStanding): boolean => server !== null && !isStopping && (outcome === null || outcome.outcome.kind === 'not-stopped');

export const hasStopped = ({ outcome }: ServerStanding): boolean => outcome !== null && hasServerEnded(outcome.outcome);

export function useServerName(): (line: Pick<PortLine, 'script' | 'name' | 'tool'>) => string {
  const t = useTranslations('workStatus.load.tool');
  return ({ script, name, tool }) => script ?? name ?? t(tool);
}

/** How long, in one unit, so that it fits after now. */
function useShortAge() {
  const t = useTranslations('thisComputer.ports');
  const words = useAgeWords();
  const openFor = useOpenFor();
  return (sinceMs: number, nowMs: number) => {
    if (nowMs - sinceMs >= DAY_MS) return openFor(sinceMs, nowMs);
    const { text } = stepAgeOf(sinceMs, nowMs, 'active');
    return t('lasts', { age: words(text.key === 'age.hours' ? { ...text, values: { ...text.values, minutes: 0 } } : text) });
  };
}

function Word({ text, place, ink }: { text: string; place: WordPlace | null; ink: string }) {
  if (place === null) return null;
  const isInside = place.side === 'start' || place.side === 'end';
  return <span className={cn('absolute top-1/2 -translate-y-1/2 whitespace-nowrap', isInside ? ink : '-ml-1 bg-[color:var(--color-canvas)] px-1 text-[color:var(--color-text-secondary)]')} style={{ left: place.left }}>{text}</span>;
}

function Ground({ lane, children }: { lane: Lane; children: ReactNode }) {
  return (
    <span className="relative block h-7 overflow-hidden rounded-chip bg-[color:var(--color-canvas)] text-label leading-label [grid-area:lane]">
      {lane.hours.map(({ atMs, x }) => <i key={atMs} aria-hidden className="absolute inset-y-0 w-px bg-[color:var(--color-divider)]" style={{ left: x }} />)}
      <i aria-hidden className="absolute inset-y-0 w-px bg-[color:var(--color-text-primary)] opacity-30" style={{ left: lane.now }} />
      {children}
    </span>
  );
}

const Bar = ({ left, width, ink }: { left: number; width: number; ink: string }) => <i aria-hidden className={cn('absolute top-0.75 h-5.5', width < THIN ? 'rounded-micro' : 'rounded-chip')} style={{ left, width, background: ink }} />;

function RunningLane({ line, lane, nowMs, isStopping }: { line: PortLine; lane: Lane; nowMs: number; isStopping: boolean }) {
  const t = useTranslations('thisComputer.ports');
  const act = useTranslations('workStatus.act.devServer');
  const locale = useLocale();
  const age = useShortAge();
  const { startedAtMs, session } = line;
  if (startedAtMs === null) return <Ground lane={lane}>{isStopping ? <Word text={act('stopping')} place={{ side: 'after', left: lane.now + 10 }} ink="" /> : null}</Ground>;
  const bar = barOf(lane, startedAtMs, null);
  const since = sinceOf(startedAtMs, nowMs, locale);
  const began = !bar.isCut ? t('startedAt', { time: timeOf(startedAtMs) }) : since.on === 'day' ? t('since.day', { date: since.date }) : t(`since.${since.on}`, { time: since.time });
  const lasts = isStopping ? act('stopping') : age(startedAtMs, nowMs);
  const place = (text: string, sides: WordPlace['side'][]) => wordPlace(bar, lane.width, textWidth(text, WORD_PX), sides);
  const ink = 'text-[color:var(--color-text-on-accent)]';
  return (
    <Ground lane={lane}>
      <Bar {...bar} ink={session ? sessionColour(session.hue) : 'var(--work-session-more)'} />
      <Word text={began} place={place(began, ['before', 'start'])} ink={ink} />
      <Word text={lasts} place={place(lasts, ['after'])} ink={ink} />
    </Ground>
  );
}

/** When it ended, and both times where nobody looked in between. */
function useEndWords() {
  const t = useTranslations('thisComputer.ports');
  return ({ endedFromMs, endedToMs }: EndedServer) => {
    const [from, to] = [timeOf(endedFromMs), timeOf(endedToMs)];
    return from === to ? { sentence: t('stoppedAt', { time: to }), short: t('stoppedAt', { time: to }) } : { sentence: t('stoppedBetween', { from, to }), short: t('stoppedBy', { time: to }) };
  };
}

function EndedLane({ server, lane }: { server: EndedServer; lane: Lane }) {
  const { sentence, short } = useEndWords()(server);
  // Without its start only the end is known, so the bar is as short as one is drawn.
  const bar = barOf(lane, server.startedAtMs ?? server.endedFromMs, server.endedFromMs);
  const placeOf = (words: string) => wordPlace(bar, lane.width, textWidth(words, WORD_PX), ['end', 'after', 'before']);
  const text = placeOf(sentence) === null ? short : sentence;
  return (
    <Ground lane={lane}>
      <Bar {...bar} ink="var(--work-unheld-body)" />
      <Word text={text} place={placeOf(text)} ink="text-[color:var(--color-text-primary)]" />
    </Ground>
  );
}

interface ServerRowsProps {
  /** `null`: none were read. */
  servers: readonly PortLine[] | null;
  ended: readonly EndedServer[];
  /** What stands in the place of the rows while none were read. */
  notRead: string;
  /** Why the figures are not of now. */
  failed: string | null;
  stops: ServerStops;
  /** By their ids, as every other list on the view names them. */
  worktreeNames: ReadonlyMap<string, string>;
  openKey: string | undefined;
  isAway: (ports: readonly number[], words: readonly (string | null)[]) => boolean;
  /** `key` tells one of two servers that had the same port. */
  onOpen: (port: number, key: string) => void;
  nowMs: number;
  laneWidth: number;
  isFolded: boolean;
}

/** Every server on one scale of time, those that run before those that ended. */
export function ServerRows({ servers, ended, notRead, failed, stops, worktreeNames, openKey, isAway, onOpen, nowMs, laneWidth, isFolded }: ServerRowsProps) {
  const t = useTranslations('thisComputer.ports');
  const nameOf = useServerName();
  const running = servers ?? [];
  const starts = [...running.map(({ startedAtMs }) => startedAtMs ?? nowMs), ...ended.map(({ startedAtMs, endedFromMs }) => startedAtMs ?? endedFromMs)].join();
  const lane = useMemo(() => laneOf(starts === '' ? [] : starts.split(',').map(Number), nowMs, laneWidth), [starts, nowMs, laneWidth]);
  const stopOf = useRowStop([...running, ...ended].map(({ key }) => key), openKey);
  const count = running.length + ended.length;
  const row = (key: string, ports: readonly number[], name: string, { folder, worktreeId }: Pick<PortLine, 'folder' | 'worktreeId'>, isEnded: boolean, drawn: ReactNode, attributes?: Record<string, string | undefined>) => {
    const away = isAway(ports, [name, folder]);
    const isOpen = openKey === key;
    const worktreeName = worktreeId === null ? undefined : worktreeNames.get(worktreeId);
    return (
      <li key={key} data-testid={isEnded ? 'ports-ended' : 'ports-server'} data-port={ports[0]} data-away={away || undefined} {...attributes} className={cn(rowClass({ isOpen, canPress: true }), awayClass(away, failed !== null))}>
        <button type="button" {...stopOf(key)} data-away={away || undefined} aria-current={isOpen || undefined} onClick={() => onOpen(ports[0]!, key)} className={cn('computer-columns size-full rounded-panel text-left', FOCUS)}>
          <span className="flex min-w-0 items-center [grid-column:sign/name] [grid-row:1]">
            <span title={ports.join(', ')} className={cn(PORT_FACE, 'w-15.5 flex-none', isEnded ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-primary)]')}>{ports[0]}</span>
            <span title={name} className={cn('max-w-49 truncate text-body-lg leading-body-lg', isEnded ? 'text-[color:var(--color-text-secondary)]' : cn(EMPHASIS, 'text-[color:var(--color-text-primary)]'))}>{name}</span>
          </span>
          {folder === null ? null : <WorktreeName name={worktreeName ?? folder} title={folder} className="pr-4 text-body leading-body text-[color:var(--color-text-tertiary)] [grid-column:fact/memory] [grid-row:1] @max-[860px]/list:[grid-area:fact] @max-[860px]/list:pl-8 @max-[860px]/list:pr-0" />}
          {drawn}
        </button>
      </li>
    );
  };
  return (
    <>
      <Strip label={t('servers')} count={servers === null ? undefined : t('running', { count: servers.length })} note={failed === null ? undefined : <span className="text-[color:var(--color-danger-text)]">{failed}</span>}>
        {count === 0 || failed !== null ? null : (
          <>
            <span className="[grid-area:fact] @max-[860px]/list:hidden">{t('worktree')}</span>
            <span aria-hidden className="relative h-5 whitespace-nowrap [grid-area:lane]">
              {lane.hours.map(({ atMs, x }) => <span key={atMs} className="absolute -translate-x-1/2" style={{ left: x }}>{timeOf(atMs)}</span>)}
              <span className="absolute -translate-x-1/2" style={{ left: lane.now }}>{t('now')}</span>
            </span>
          </>
        )}
      </Strip>
      {count === 0 ? <SaidBox tone="raised" testId="ports-no-servers">{servers === null ? notRead : t('noServers')}</SaidBox> : (
        <Box tone="raised" rows={count} heights={HEIGHTS[isFolded ? 'folded' : 'full'].server} label={t('servers')} testId="ports-servers">
          {running.map((line) => {
            const { outcome, isStopping } = stops.standingOf(line);
            const said = isStopping ? undefined : outcome?.words;
            return row(line.key, line.ports, nameOf(line), line, false, said === undefined
              ? <RunningLane line={line} lane={lane} nowMs={nowMs} isStopping={isStopping} />
              : <span data-testid="ports-outcome" title={said} className="truncate text-body leading-body text-[color:var(--color-text-primary)] [grid-area:lane]">{said}</span>, { 'data-status': outcome?.outcome.kind });
          })}
          {ended.map((server) => row(server.key, server.ports, nameOf(server), server, true, <EndedLane server={server} lane={lane} />))}
        </Box>
      )}
    </>
  );
}
