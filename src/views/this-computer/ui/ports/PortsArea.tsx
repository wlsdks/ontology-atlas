import type { ReactNode, RefObject } from 'react';
import { useTranslations } from 'use-intl';

import { MiddleCut } from '@/shared/ui/middle-cut-name/middle-cut-name';
import type { Monitor, PortLine, ServerStops } from '@/widgets/work-monitor';

import { memoryWords, neighboursOf, timeOf, type EndedServer, type PortFact } from '../../model/ports';
import { AreaBody, AreaHead, Card, FactList } from '../frame/AreaParts';
import { AirplayArea } from './AirplayArea';
import { CopyButton, NumberChip, type Copier } from './copying';
import { RunningServer, type NextPort } from './NextPorts';
import { FactsPlain, Line, PortTitle, ServerArea } from './ServerArea';
import { useServerName } from './ServerRows';
import { SessionsHere } from './SessionsHere';

const NEAREST = 5;

interface PortsAreaProps {
  /** `null`: no server runs and no port was asked for. */
  port: number | null;
  /** A name was typed that nothing here has. */
  isNameless: boolean;
  factOf: (port: number) => PortFact;
  next: readonly NextPort[];
  /** The ended server that is open; it stands before who has its port now. */
  ended: EndedServer | undefined;
  commonFree: readonly number[];
  monitor: Monitor;
  stops: ServerStops;
  areaRef: RefObject<HTMLDivElement | null>;
  copier: Copier;
  onOpen: (port: number) => void;
  /** Stop was pressed for the server of this port. */
  onStop: (port: number) => void;
  isNarrow: boolean;
  /** The servers were read, so that none is none. */
  isRead: boolean;
}

const Shown = ({ testId, children }: { testId: string; children: ReactNode }) => <div data-testid={testId} className="motion-swap-in flex min-h-0 flex-1 flex-col">{children}</div>;

function Chips({ label, ports, copier }: { label: string; ports: readonly number[]; copier: Copier }) {
  if (ports.length === 0) return null;
  return <Card label={label}><div className="flex flex-wrap gap-2 py-2">{ports.map((port) => <NumberChip key={port} port={port} copier={copier} />)}</div></Card>;
}

/** What has the opened port, and what can be done about it. */
export function PortsArea({ port, isNameless, factOf, next, ended, commonFree, monitor, stops, areaRef, copier, onOpen, onStop, isNarrow, isRead }: PortsAreaProps) {
  const t = useTranslations('thisComputer.ports');
  const tool = useTranslations('workStatus.load.tool');
  const nameOf = useServerName();
  if (isNameless) return <Shown testId="ports-area"><AreaHead title={t('noName')} /></Shown>;
  if (port === null) {
    return (
      <Shown testId="ports-area">
        <AreaHead title={t(isRead ? 'noServers' : 'common')} />
        <AreaBody><Chips label={t('freeCount')} ports={commonFree} copier={copier} /></AreaBody>
      </Shown>
    );
  }
  const endWords = ({ endedFromMs, endedToMs }: EndedServer) => {
    const [from, to] = [timeOf(endedFromMs), timeOf(endedToMs)];
    return from === to ? to : t('between', { from, to });
  };
  const holderName = (line: PortLine) => (line.holder === 'macos' ? t('answer.macos') : t('answer.app', { name: line.isServer ? nameOf(line) : (line.name ?? tool(line.tool)) }));
  const fact = factOf(port);
  // One set aside for a worktree is no choice for another.
  const nearest = neighboursOf(port).filter((each) => factOf(each)?.kind === 'free' && !next.some((one) => one.port === each));
  const following = nearest.find((each) => each > port);
  const near = <Chips label={t('nearFree')} ports={nearest.filter((each) => each !== following).slice(0, NEAREST)} copier={copier} />;
  const leaveOn = following === undefined ? near : (
    <>
    <Card label={t('leaveOn')} testId="ports-leave-on">
      <div className="flex items-center gap-4">
        <div className="min-w-0 flex-1"><FactList facts={[{ name: t('nextFree'), value: <span className="font-terminal text-terminal">{following}<span className="ml-2.5 font-sans text-body-lg text-[color:var(--color-text-tertiary)]">{t('freeCount')}</span></span> }]} /></div>
        <CopyButton text={String(following)} copier={copier} />
      </div>
    </Card>
    {near}
    </>
  );

  if (ended) {
    const answer = ended.lineKey === undefined ? null : stops.standingOf({ key: ended.lineKey }).outcome;
    const said = answer?.atMs === ended.endedToMs ? answer.words : null;
    return (
      <div ref={areaRef} className="contents">
      <Shown key={ended.key} testId="ports-ended-area">
        <AreaHead title={<PortTitle port={port}>{nameOf(ended)}</PortTitle>} second={said === null ? undefined : <Line><p data-testid="ports-area-outcome" className="break-keep">{said}</p></Line>} />
        <AreaBody>
          <FactsPlain>
            <FactList facts={[
              ...(ended.startedAtMs === null ? [] : [{ name: t('fact.since'), value: timeOf(ended.startedAtMs) }]),
              { name: t('fact.stopped'), value: endWords(ended) },
              ...(ended.folder === null ? [] : [{ name: t('worktree'), value: <span title={ended.folder} className="truncate">{ended.folder}</span> }]),
              ...(fact === null ? [] : [{ name: t('fact.now'), value: fact.kind === 'held' ? holderName(fact.line) : <span className="flex items-center gap-3">{t(`answer.${fact.kind}`)}{fact.kind === 'free' ? <NumberChip port={port} copier={copier} /> : null}</span> }]),
            ]} />
          </FactsPlain>
          <SessionsHere worktreeId={ended.worktreeId} monitor={monitor} />
        </AreaBody>
      </Shown>
      </div>
    );
  }

  if (fact?.kind === 'held') {
    const { line } = fact;
    if (line.isServer) return <ServerArea key={line.key} line={line} port={port} monitor={monitor} stops={stops} areaRef={areaRef} copier={copier} onStop={onStop} isNarrow={isNarrow} />;
    if (line.isAirplay && (port === 5000 || port === 7000)) return <AirplayArea key={port} port={port} line={line} leaveOn={leaveOn} />;
    const name = line.name ?? tool(line.tool);
    const others = line.ports.filter((each) => each !== port);
    return (
      <Shown key={port} testId="ports-area">
        <AreaHead title={<PortTitle port={port}>{holderName(line)}</PortTitle>} />
        <AreaBody>
          <FactsPlain>
            <FactList facts={[
              { name: t('fact.program'), value: <span title={name} className="truncate">{name}</span> },
              ...(others.length === 0 ? [] : [{ name: t('airplay.also'), value: <span className="py-1 font-terminal text-terminal">{others.join(', ')}</span> }]),
              ...(line.memoryBytes === null ? [] : [{ name: t('fact.memory'), value: memoryWords(line.memoryBytes) }]),
            ]} />
          </FactsPlain>
          {leaveOn}
        </AreaBody>
      </Shown>
    );
  }

  const planned = next.find((each) => each.port === port);
  if (planned && (fact === null || fact.kind === 'free')) {
    return (
      <Shown key={port} testId="ports-next-area">
        <AreaHead title={<PortTitle port={port}>{planned.name}</PortTitle>} second={planned.branch === null ? undefined : <span title={planned.branch} className="flex min-w-0 font-terminal text-code"><MiddleCut name={planned.branch} keepEnd={18} wholeUpTo={30} /></span>} actions={<CopyButton text={String(port)} copier={copier} variant="primary" />} />
        <AreaBody>
          {planned.servers.length === 0 ? null : <FactsPlain><FactList facts={[{ name: t('servers'), value: <span className="flex flex-wrap gap-x-4 font-terminal text-terminal">{planned.servers.map((each) => <RunningServer key={each} port={each} onOpen={onOpen} />)}</span> }]} /></FactsPlain>}
          <SessionsHere worktreeId={planned.worktreeId} monitor={monitor} />
          <Chips label={t('nearFree')} ports={nearest.slice(0, NEAREST)} copier={copier} />
        </AreaBody>
      </Shown>
    );
  }

  const isFree = fact?.kind === 'free';
  return (
    <Shown key={port} testId="ports-area">
      <AreaHead
        title={<PortTitle port={port}>{isFree ? t('answer.free') : undefined}</PortTitle>}
        second={fact === null || isFree ? undefined : t(`answer.${fact.kind}`)}
        actions={isFree ? <CopyButton text={String(port)} copier={copier} variant="primary" /> : undefined} />
      <AreaBody>{isFree ? <Chips label={t('nearFree')} ports={nearest.slice(0, NEAREST)} copier={copier} /> : fact === null ? null : leaveOn}</AreaBody>
    </Shown>
  );
}
