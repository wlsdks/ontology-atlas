import { useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { writeLoadRead } from '@/shared/lib/preferences/work-status-preferences';
import { Button, LiveAnnouncer } from '@/shared/ui';
import { factsOf, leaveQuestion, portLinesOf, useLastSamples, useServerStops, type Monitor } from '@/widgets/work-monitor';

import { appRowsOf, COMMON_PORTS, commonOf, factOf, inPlaces, inTabOrder, neighboursOf, newestOf, portOf } from '../../model/ports';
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
import { ServerRows, useServerName, type EndedServer } from './ServerRows';
import { usePortsTried } from './use-ports-tried';

/** Under this width of the list its second fact goes under the name, as `computer-columns` says. */
const FOLDED_UNDER = 860;
const BEFORE_LANE = { full: 562, folded: 412 };
const AFTER_LANE = 14;
/** With the load not read, how often the common ports are tried all the same. */
const TRY_MS = 5000;

const NO_NEXT: readonly NextPort[] = [];
const NO_ENDED: readonly EndedServer[] = [];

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
  const list = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const width = useBox(list)?.width ?? 0;
  const copier = useCopier();
  const isOff = load.status === 'off';
  const isNumber = /^\d+$/.test(text);
  const typed = portOf(text);
  const typedName = isNumber || text.trim() === '' ? null : text.trim().toLocaleLowerCase(locale);

  const sessions = monitor.sessions.filter((session) => session.endedAtMs === null);
  const lines = isOff || load.namesGone || !latest?.ports ? null : portLinesOf(latest.ports, sessions);
  const stops = useServerStops({ root, list: area, lines, begunAfterMs: load.begunAfterMs, offersStand, nowMs });
  const servers = stops.servers && inTabOrder(stops.servers);
  const others = lines?.filter(({ isServer }) => !isServer) ?? [];
  const next = NO_NEXT;
  const ended = NO_ENDED;
  const facts = latest && lines ? factsOf(latest, sessions) : null;
  const unplaced = appRowsOf(others, facts);
  const [places, setPlaces] = useState<readonly string[]>([]);
  const apps = inPlaces(unplaced, places);
  const order = apps.map(({ key }) => key);
  if (order.join('\n') !== places.join('\n')) setPlaces(order);

  const has = (words: readonly (string | null)[]) => typedName !== null && words.some((each) => each?.toLocaleLowerCase(locale).includes(typedName));
  const named = typedName === null ? null : (
    servers?.find((line) => has([nameOf(line), line.folder]))?.ports[0]
    ?? ended.find(({ name, folder }) => has([name, folder]))?.ports[0]
    ?? next.find(({ name }) => has([name]))?.port
    ?? apps.find(({ isMacos, name, tool: kind }) => has([isMacos ? t('resources.macos') : (name ?? tool(kind))]))?.ports[0]
    ?? null
  );
  const byItself = (servers && newestOf(servers)?.ports[0]) ?? next[0]?.port ?? null;
  const shown = typed ?? named ?? opened ?? byItself;

  const reading = isOff ? Math.floor(nowMs / TRY_MS) : latest;
  const isTyping = typed !== null;
  const asked = shown === null || COMMON_PORTS.some((each) => each === shown) ? COMMON_PORTS : [...COMMON_PORTS, shown];
  const tried = usePortsTried(reading, asked, { isTyping, visible });
  const isServerShown = servers?.some(({ ports }) => shown !== null && ports.includes(shown)) ?? false;
  const near = usePortsTried(reading, shown === null || isServerShown ? [] : neighboursOf(shown), { isTyping, visible });
  const held = [...(stops.servers ?? []), ...others];
  const fact = (port: number) => factOf(port, held, tried) ?? factOf(port, [], near);

  const openLine = servers?.find(({ ports }) => shown !== null && ports.includes(shown));
  const askedLine = servers?.find((line) => stops.standingOf(line).asked !== null);
  const isQuestionLeft = askedLine !== undefined && askedLine.key !== openLine?.key;
  useEffect(() => {
    if (isQuestionLeft) leaveQuestion();
  }, [isQuestionLeft]);
  useEffect(() => leaveQuestion, []);

  const open = (port: number) => {
    setText('');
    onPort?.(port);
  };
  const isAway = (ports: readonly number[], words: readonly (string | null)[]) => (typed !== null ? !ports.includes(typed) : typedName !== null && !has(words));
  const isFolded = width < FOLDED_UNDER;
  const laneWidth = Math.max(0, width - BEFORE_LANE[isFolded ? 'folded' : 'full'] - AFTER_LANE);
  const hasFailed = !isOff && (load.status === 'failed' || isStale);
  return (
    <>
      <Panes
        listLabel={own('servers')} areaLabel={own('details')} listRef={list}
        list={(
          <>
            <PortField text={text} onText={setText} onDown={() => list.current?.querySelector<HTMLElement>('[data-port-row]:not([data-away])')?.focus()} />
            {width === 0 ? null : (
              <>
                {isOff ? <><Strip label={own('servers')} /><LoadIsOff /></> : (
                  <ServerRows
                    servers={servers} ended={ended} stops={stops} openKey={openLine?.key ?? ended.find(({ ports }) => shown !== null && ports.includes(shown))?.key}
                    notRead={latest === null && !hasFailed ? t('resources.reading') : t('bar.unread', { what: t('resources.ports') })}
                    failed={hasFailed ? t('tower.failed') : null}
                    isAway={isAway} onOpen={open} nowMs={nowMs} laneWidth={laneWidth} isFolded={isFolded} />
                )}
                <NextPorts next={next} openPort={shown} isAway={isAway} onOpen={open} copier={copier} isFolded={isFolded} />
                <CommonPorts factOf={fact} openPort={shown} isAway={isAway} onOpen={open} width={width} isFolded={isFolded} />
                <AppRows apps={apps} openPort={shown} isAway={isAway} onOpen={open} isFolded={isFolded} isStale={hasFailed} />
              </>
            )}
          </>
        )}
        area={<PortsArea port={shown} isNameless={typedName !== null && named === null} factOf={fact} next={next} ended={ended} commonFree={commonOf(fact).free} monitor={monitor} stops={stops} areaRef={area} copier={copier} isNarrow={isFolded} isRead={servers !== null} />} />
      <LiveAnnouncer message={copier.copied === null ? stops.announced : own('copied')} />
    </>
  );
}
