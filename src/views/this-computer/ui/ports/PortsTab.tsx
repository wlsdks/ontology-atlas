import { useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { writeLoadRead } from '@/shared/lib/preferences/work-status-preferences';
import { Button, LiveAnnouncer } from '@/shared/ui';
import { factsOf, leaveQuestion, portLinesOf, useLastSamples, useServerStops, type Monitor, type PortLine } from '@/widgets/work-monitor';

import { namesApart } from '../../model/clean-up-rows';
import { appRowsOf, COMMON_PORTS, commonOf, endedHereOf, endedTogether, factOf, inPlaces, inTabOrder, neighboursOf, newestOf, portOf, serversAt, sessionsAt, withoutThoseShown } from '../../model/ports';
import { commonRowsOf, foldedOf, roomOf } from '../../model/ports-room';
import { useBox } from '../chart/Drawing';
import { Box, rowClass, Strip } from '../frame/Box';
import { Panes } from '../frame/Panes';
import { AppRows } from './AppRows';
import { CommonPorts } from './CommonPorts';
import { useCopier } from './copying';
import { NextPorts, type NextPort } from './NextPorts';
import { PortField } from './PortField';
import { PortsArea } from './PortsArea';
import { EMPHASIS } from './row-parts';
import { hasStopped, ServerRows, useServerName } from './ServerRows';
import { useEndedHere } from './use-ended-here';
import { usePortsTried } from './use-ports-tried';
import { useNextPorts, useServersEnded } from './use-repository-ports';

/** Under this width of the list its second fact goes under the name, as `computer-columns` says. */
const FOLDED_UNDER = 860;
const BEFORE_LANE = { full: 562, folded: 412 };
const AFTER_LANE = 14;
/** With the load not read, how often the common ports are tried all the same. */
const TRY_MS = 5000;
const NO_BOX = { width: 0, height: 0 };

interface PortsTabProps {
  monitor: Monitor;
  /** The opened port. */
  port?: number;
  onPort?: (port: number | null) => void;
}

function LoadIsOff() {
  const t = useTranslations('workStatus');
  return (
    <Box tone="raised" rows={1} heights={{ least: 72, most: 72 }} testId="computer-off">
      <li className={`${rowClass()} flex items-center gap-4 px-5`}>
        <div className="min-w-0 flex-1">
          <p className={`text-body-lg leading-body-lg text-[color:var(--color-text-primary)] ${EMPHASIS}`}>{t('load.off')}</p>
          <p className="text-body leading-body text-[color:var(--color-text-tertiary)]">{t('reads.load.caption')}</p>
        </div>
        <Button size="sm" variant="fill" onClick={() => writeLoadRead(true)}>{t('reads.turnOn')}</Button>
      </li>
    </Box>
  );
}

/** Which program has a port, and the stop of a server of this repository. */
export function PortsTab({ monitor, port: opened, onPort }: PortsTabProps) {
  const t = useTranslations('workStatus');
  const own = useTranslations('thisComputer.ports');
  const locale = useLocale();
  const nameOf = useServerName();
  const tool = useTranslations('workStatus.load.tool');
  const { load, root, nowMs, visible } = monitor;
  const { latest, isStale, offersStand } = useLastSamples(monitor);
  const [text, setText] = useState('');
  /** Which row was pressed: an ended server and one that runs may have had one port. */
  const [picked, setPicked] = useState<string | null>(null);
  /** The port whose Stop was pressed: its server stays open whatever its end leaves to choose from. */
  const [stopped, setStopped] = useState<number | null>(null);
  const [isRestOpen, setRestOpen] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const { width, height } = useBox(list) ?? NO_BOX;
  const copier = useCopier();
  const isOff = load.status === 'off';
  const isNumber = /^\d+$/.test(text);
  const typed = portOf(text);
  const typedName = isNumber || text.trim() === '' ? null : text.trim().toLocaleLowerCase(locale);

  const sessions = monitor.sessions.filter((session) => session.endedAtMs === null);
  const lines = isOff || load.namesGone || !latest?.ports ? null : portLinesOf(latest.ports, sessions);
  const stops = useServerStops({ root, list: area, lines, begunAfterMs: load.begunAfterMs, offersStand, nowMs });
  const hasEnded = (line: PortLine) => hasStopped(stops.standingOf(line));
  const servers = stops.servers && inTabOrder(stops.servers.filter((line) => !hasEnded(line)));
  const answered = stops.servers?.filter(hasEnded) ?? [];
  const freed = answered.filter((line) => stops.standingOf(line).outcome?.outcome.kind === 'stopped').flatMap(({ ports }) => ports);
  const others = lines?.filter(({ isServer }) => !isServer) ?? [];
  const reading = isOff ? Math.floor(nowMs / TRY_MS) : latest;
  const read = useServersEnded(root, latest, visible && !isOff && latest !== null);
  const ended = withoutThoseShown(endedTogether(read, useEndedHere(root, stops), answered.map((line) => endedHereOf(line, stops.standingOf(line).outcome!.atMs)), nowMs), servers ?? []);
  // Of all of them: one that is left out would give its port up.
  const nextPorts = useNextPorts(root, monitor.worktrees.map(({ id }) => id), reading, visible, freed);
  const present = monitor.worktrees.filter(({ missing }) => !missing);
  const names = namesApart(present.map(({ path }) => path));
  const { first, rest } = foldedOf(present.map(({ id, branch }, index): NextPort => ({
    worktreeId: id, name: names[index]!, branch, port: nextPorts.get(id) ?? null, sessions: sessionsAt(sessions, id),
    servers: serversAt(servers ?? [], id).map(({ ports }) => ports[0]!),
  })), (each) => each.sessions.length > 0 || each.servers.length > 0);
  const next = [...first, ...rest];
  const facts = latest && lines ? factsOf(latest, sessions) : null;
  const unplaced = appRowsOf(others, facts);
  const [places, setPlaces] = useState<readonly string[]>([]);
  const apps = inPlaces(unplaced, places);
  const order = apps.map(({ key }) => key);
  if (order.join('\n') !== places.join('\n')) setPlaces(order);

  const has = (words: readonly (string | null)[]) => typedName !== null && words.some((each) => each?.toLocaleLowerCase(locale).includes(typedName));
  const named = typedName === null ? null : (
    servers?.find((line) => has([nameOf(line), line.folder]))?.ports[0]
    ?? ended.find((server) => has([nameOf(server), server.folder]))?.ports[0]
    ?? next.find(({ name, port }) => port !== null && has([name]))?.port
    ?? apps.find(({ isMacos, name, tool: kind }) => has([isMacos ? t('resources.macos') : (name ?? tool(kind))]))?.ports[0]
    ?? null
  );
  const byItself = (servers && newestOf(servers)?.ports[0]) ?? next.find(({ port }) => port !== null)?.port ?? null;
  const shown = typed ?? stopped ?? named ?? opened ?? byItself;

  const isTyping = typed !== null;
  const asked = shown === null || COMMON_PORTS.some((each) => each === shown) ? COMMON_PORTS : [...COMMON_PORTS, shown];
  const tried = usePortsTried(reading, asked, { isTyping, visible, freed });
  const isServerShown = servers?.some(({ ports }) => shown !== null && ports.includes(shown)) ?? false;
  const near = usePortsTried(reading, shown === null || isServerShown ? [] : neighboursOf(shown), { isTyping, visible, freed });
  const held = [...(servers ?? []), ...others];
  const fact = (port: number) => factOf(port, held, tried) ?? factOf(port, [], near);

  const holdsShown = ({ ports }: { ports: readonly number[] }) => shown !== null && ports.includes(shown);
  const pickedEnded = typed === null && named === null ? ended.find((server) => server.key === picked && holdsShown(server)) : undefined;
  const stoppedHere = stopped !== shown ? undefined : ended.find((server) => server.lineKey !== undefined && holdsShown(server) && !servers?.some(({ key }) => key === server.lineKey));
  const openedEnded = stoppedHere ?? pickedEnded;
  const openLine = openedEnded ? undefined : servers?.find(holdsShown);
  const openEnded = openedEnded ?? (held.some(holdsShown) ? undefined : ended.find(holdsShown));
  const askedLine = servers?.find((line) => stops.standingOf(line).asked !== null);
  const isQuestionLeft = askedLine !== undefined && askedLine.key !== openLine?.key;
  useEffect(() => {
    if (isQuestionLeft) leaveQuestion();
  }, [isQuestionLeft]);
  useEffect(() => leaveQuestion, []);

  const open = (port: number, key: string | null = null) => {
    setText('');
    setPicked(key);
    setStopped(null);
    onPort?.(port);
  };
  const isAway = (ports: readonly number[], words: readonly (string | null)[]) => (typed !== null ? !ports.includes(typed) : typedName !== null && !has(words));
  const isFolded = width < FOLDED_UNDER;
  const laneWidth = Math.max(0, width - BEFORE_LANE[isFolded ? 'folded' : 'full'] - AFTER_LANE);
  // What was asked for never hides behind the fold.
  const isUnfolded = isRestOpen || rest.some(({ port }) => port !== null && port === shown);
  const shownNext = isUnfolded ? next : first;
  const common = commonOf(fact);
  const commonRows = commonRowsOf(common, width, isFolded);
  const { columns, appLines } = roomOf({ width, height }, isFolded, { servers: Math.max(1, (servers?.length ?? 0) + (isOff ? 0 : ended.length)), worktrees: shownNext.length, hasFold: rest.length > 0, common: commonRows.rows.length, apps: apps.map(({ ports }) => ports.length) });
  const hasFailed = !isOff && (load.status === 'failed' || isStale);
  return (
    <>
      <Panes
        listLabel={own('servers')} areaLabel={own('details')} listRef={list}
        list={(
          <>
            <PortField text={text} onText={(next) => { setText(next); setStopped(null); }} onDown={() => list.current?.querySelector<HTMLElement>('[data-port-row]:not([data-away])')?.focus()} />
            {width === 0 ? null : (
              <>
                {isOff ? <><Strip label={own('servers')} /><LoadIsOff /></> : (
                  <ServerRows
                    servers={servers} ended={ended} stops={stops} worktreeNames={new Map(next.map(({ worktreeId, name }) => [worktreeId, name]))} openKey={openLine?.key ?? openEnded?.key}
                    notRead={latest === null && !hasFailed ? t('resources.reading') : t('bar.unread', { what: t('resources.ports') })}
                    failed={hasFailed ? t('tower.failed') : null}
                    isAway={isAway} onOpen={open} nowMs={nowMs} laneWidth={laneWidth} isFolded={isFolded} />
                )}
                <NextPorts next={shownNext} behind={rest.length} isUnfolded={isUnfolded} onToggle={() => setRestOpen(!isUnfolded)} columns={columns} openPort={openLine || openEnded ? null : shown} isAway={isAway} onOpen={open} copier={copier} isFolded={isFolded} />
                <CommonPorts {...commonRows} openPort={shown} isAway={isAway} onOpen={open} />
                <AppRows apps={apps} lines={appLines} openPort={shown} isAway={isAway} onOpen={open} isFolded={isFolded} isStale={hasFailed} />
              </>
            )}
          </>
        )}
        area={<PortsArea port={shown} isNameless={typedName !== null && named === null} factOf={fact} next={next} ended={openEnded} commonFree={common.free} monitor={monitor} stops={stops} areaRef={area} copier={copier} onOpen={open} onStop={setStopped} isNarrow={isFolded} isRead={servers !== null} />} />
      <LiveAnnouncer message={copier.copied === null ? stops.announced : own('copied')} />
    </>
  );
}
