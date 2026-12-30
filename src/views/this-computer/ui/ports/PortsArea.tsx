import type { ReactNode, RefObject } from 'react';
import { useTranslations } from 'use-intl';

import type { Monitor, PortLine, ServerStops } from '@/widgets/work-monitor';

import { memoryWords, neighboursOf, timeOf, worktreeOf, type PortFact } from '../../model/ports';
import { AreaBody, AreaHead, Card, FactList } from '../frame/AreaParts';
import { AirplayArea } from './AirplayArea';
import { CopyButton, NumberChip, type Copier } from './copying';
import type { NextPort } from './NextPorts';
import { addressOf, FactsPlain, PortTitle, ServerArea } from './ServerArea';
import type { EndedServer } from './ServerRows';
import { SessionsHere } from './SessionsHere';

const NEAREST = 5;

interface PortsAreaProps {
  /** `null`: no server runs and no port was asked for. */
  port: number | null;
  /** A name was typed that nothing here has. */
  isNameless: boolean;
  factOf: (port: number) => PortFact;
  next: readonly NextPort[];
  ended: readonly EndedServer[];
  commonFree: readonly number[];
  monitor: Monitor;
  stops: ServerStops;
  areaRef: RefObject<HTMLDivElement | null>;
  copier: Copier;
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
export function PortsArea({ port, isNameless, factOf, next, ended, commonFree, monitor, stops, areaRef, copier, isNarrow, isRead }: PortsAreaProps) {
  const t = useTranslations('thisComputer.ports');
  const tool = useTranslations('workStatus.load.tool');
  if (isNameless) return <Shown testId="ports-area"><AreaHead title={t('noName')} /></Shown>;
  if (port === null) {
    return (
      <Shown testId="ports-area">
        <AreaHead title={t(isRead ? 'noServers' : 'common')} />
        <AreaBody><Chips label={t('freeCount')} ports={commonFree} copier={copier} /></AreaBody>
      </Shown>
    );
  }
  const sessionsIn = (id: string | undefined) => (id === undefined ? [] : monitor.sessions.filter(({ agent, endedAtMs }) => endedAtMs === null && agent.worktreeIds.includes(id)));
  const sessionsOf = ({ folder, holder }: PortLine) => (holder === 'outsideAgent' ? [] : sessionsIn(worktreeOf(folder, monitor.worktrees)?.id));
  const fact = factOf(port);
  const nearest = neighboursOf(port).filter((each) => factOf(each)?.kind === 'free');
  const following = nearest.find((each) => each > port);
  const leaveOn = following === undefined ? null : (
    <Card label={t('leaveOn')} testId="ports-leave-on">
      <div className="flex items-center gap-4">
        <div className="min-w-0 flex-1"><FactList facts={[{ name: t('nextFree'), value: <span className="font-terminal text-terminal">{following}<span className="ml-2.5 font-sans text-body-lg text-[color:var(--color-text-tertiary)]">{t('freeCount')}</span></span> }]} /></div>
        <CopyButton text={String(following)} copier={copier} />
      </div>
    </Card>
  );

  if (fact?.kind === 'held') {
    const { line } = fact;
    if (line.isServer) return <ServerArea key={line.key} line={line} port={port} monitor={monitor} stops={stops} sessions={sessionsOf(line)} areaRef={areaRef} copier={copier} isNarrow={isNarrow} />;
    if (line.isAirplay && (port === 5000 || port === 7000)) return <AirplayArea key={port} port={port} line={line} leaveOn={leaveOn} />;
    const name = line.name ?? tool(line.tool);
    const others = line.ports.filter((each) => each !== port);
    return (
      <Shown key={port} testId="ports-area">
        <AreaHead title={<PortTitle port={port}>{line.holder === 'macos' ? t('answer.macos') : t('answer.app', { name })}</PortTitle>} />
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

  const after = ended.find(({ ports }) => ports.includes(port));
  if (after) {
    return (
      <Shown key={after.key} testId="ports-ended-area">
        <AreaHead title={<PortTitle port={port}>{after.name}</PortTitle>} actions={<CopyButton text={addressOf(port)} copier={copier} label={t('copyAddress')} />} />
        <AreaBody>
          <FactsPlain>
            <FactList facts={[
              { name: t('fact.since'), value: timeOf(after.startedAtMs) },
              { name: t('fact.stopped'), value: timeOf(after.endedAtMs) },
              ...(after.folder === null ? [] : [{ name: t('worktree'), value: after.folder }]),
              ...(fact === null ? [] : [{ name: t('fact.now'), value: t(`answer.${fact.kind}`) }]),
            ]} />
          </FactsPlain>
        </AreaBody>
      </Shown>
    );
  }

  const planned = next.find((each) => each.port === port);
  if (planned && (fact === null || fact.kind === 'free')) {
    return (
      <Shown key={port} testId="ports-next-area">
        <AreaHead title={<PortTitle port={port}>{planned.name}</PortTitle>} actions={<CopyButton text={String(port)} copier={copier} variant="primary" />} />
        <AreaBody><SessionsHere place={planned.name} sessions={sessionsIn(planned.worktreeId)} monitor={monitor} /></AreaBody>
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
