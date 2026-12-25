import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';

import { SessionTile } from '../SessionTile';
import { MorePorts } from './MorePorts';
import { FolderName, ScriptName } from './ServerNames';
import type { PortLine } from './port-lines';
import { RESOURCE_FORM, type ResourceSize } from './resource-form';
import { useOpenFor } from './use-open-for';

const SHOWN_PORTS = 8;

/** Its port numbers. The plate is one grey, whoever holds them. */
function Plate({ ports, size }: { ports: readonly number[]; size: ResourceSize }) {
  return (
    <div className={cn('flex flex-none flex-wrap content-center items-center bg-[color:var(--work-unheld-body)] px-3 py-1 font-mono font-[var(--font-weight-emphasis)] tabular-nums tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)]', size === 's' ? 'gap-x-2.5 text-title leading-display' : 'gap-x-3 text-display leading-display')} style={{ width: RESOURCE_FORM[size].portPlate }}>
      {ports.slice(0, SHOWN_PORTS).map(port => <span key={port}>{port}</span>)}
      <MorePorts ports={ports.slice(SHOWN_PORTS)} />
    </div>
  );
}

/** The folder, and under it what runs there; without a folder to name, the script and its kind, or the program alone. */
function What({ line: { folder, script, name, tool } }: { line: PortLine }) {
  const t = useTranslations('workStatus.load.tool');
  const program = name ?? t(tool);
  const scriptName = script && <ScriptName script={script} className="font-mono" />;
  const programName = <span title={program} className="truncate">{program}</span>;
  const lead = folder ? <FolderName folder={folder} /> : (scriptName ?? programName);
  const under = folder ? (scriptName ?? programName) : scriptName && programName;
  return (
    <div className="flex min-w-0 flex-1 flex-col justify-center px-3">
      <div className="flex min-w-0 font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{lead}</div>
      {under ? <div className="flex h-5 min-w-0 items-center text-label leading-label">{under}</div> : null}
    </div>
  );
}

function TimeAndHolder({ line: { holder, session, startedAtMs }, size, nowMs }: { line: PortLine; size: ResourceSize; nowMs: number }) {
  const t = useTranslations('workStatus');
  const short = size === 's';
  const openFor = useOpenFor({ short });
  const whose = {
    session: null,
    outsideAgent: t(short ? 'resources.outsideAgentShort' : 'resources.outsideAgent'),
    agent: t('tool.unknown'),
    macos: t('resources.macos'),
    outside: t('resources.outside'),
  }[holder];
  return (
    <div className="flex flex-none flex-col items-end justify-center whitespace-nowrap pr-3">
      {startedAtMs === null ? null : <span className="tabular-nums text-[color:var(--color-text-primary)]">{openFor(startedAtMs, nowMs)}</span>}
      <span className="flex h-5 items-center gap-1.5">
        {session ? (
          <>
            <SessionTile number={session.number} hue={session.hue} />
            <span title={session.name} className={short ? 'sr-only' : cn('truncate', size === 'w' ? 'max-w-60' : 'max-w-25')}>{session.name}</span>
          </>
        ) : whose}
      </span>
    </div>
  );
}

/** What stands in the bar in place of the server's own words. */
export interface SaidOfServer {
  words: ReactNode;
  /** The words name the ports themselves. */
  hidesPorts: boolean;
}

/** A server on one line: its ports, what it is, how long it has run and for whom, and what can be done with it. */
export function ServerBar({ line, said, size, dim, action, nowMs }: { line: PortLine; said: SaidOfServer | null; size: ResourceSize; dim: boolean; action: ReactNode; nowMs: number }) {
  return (
    <div className="flex" style={{ minHeight: RESOURCE_FORM[size].serverBar }}>
      <div className={cn('flex min-w-0 flex-1', dim && 'opacity-55')}>
        {said?.hidesPorts ? null : <Plate ports={line.ports} size={size} />}
        {said ? <div className="min-w-0 flex-1 self-center px-3 py-1">{said.words}</div> : (
          <>
            <What line={line} />
            <TimeAndHolder line={line} size={size} nowMs={nowMs} />
          </>
        )}
      </div>
      {action ? <div className="flex flex-none items-center pr-3">{action}</div> : null}
    </div>
  );
}
