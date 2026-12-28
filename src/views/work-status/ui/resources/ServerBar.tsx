import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';

import { SessionTile } from '../SessionTile';
import { MorePorts } from './MorePorts';
import { FolderName, ScriptName } from './ServerNames';
import type { PortLine } from './port-lines';
import { PORT_NUMBERS_CLASS } from './port-row';
import { useOpenFor } from './use-open-for';

const SHOWN_PORTS = 2;

/** The folder, and under it what runs there; without a folder to name, the script and its kind, or the program alone. */
function What({ line: { folder, script, name, tool } }: { line: PortLine }) {
  const t = useTranslations('workStatus.load.tool');
  const program = name ?? t(tool);
  const scriptName = script && <ScriptName script={script} className="font-mono" />;
  const programName = <span title={program} className="truncate">{program}</span>;
  const lead = folder ? <FolderName folder={folder} /> : (scriptName ?? programName);
  const under = folder ? (scriptName ?? programName) : scriptName && programName;
  return (
    <div className="flex min-w-0 flex-1 flex-col justify-center pr-3">
      <div className="flex min-w-0 font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{lead}</div>
      {under ? <div className="flex h-5 min-w-0 items-center text-label leading-label">{under}</div> : null}
    </div>
  );
}

function TimeAndHolder({ line: { holder, session, startedAtMs }, nowMs }: { line: PortLine; nowMs: number }) {
  const t = useTranslations('workStatus');
  const openFor = useOpenFor();
  const whose = {
    session: null,
    outsideAgent: t('resources.outsideAgent'),
    agent: t('tool.unknown'),
    macos: t('resources.macos'),
    outside: t('resources.outside'),
  }[holder];
  return (
    <div className="flex flex-none flex-col items-end justify-center whitespace-nowrap">
      {startedAtMs === null ? null : <span className="tabular-nums text-[color:var(--color-text-primary)]">{openFor(startedAtMs, nowMs)}</span>}
      <span className="flex h-5 items-center gap-1.5">
        {session ? (
          <>
            <SessionTile number={session.number} hue={session.hue} />
            <span title={session.name} className="max-w-25 truncate">{session.name}</span>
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

/** A server on one line: its ports, what it is, what can be done with it, and last how long it has run and for whom, so the times of all rows end in one column. */
export function ServerBar({ line, said, dim, action, nowMs }: { line: PortLine; said: SaidOfServer | null; dim: boolean; action: ReactNode; nowMs: number }) {
  return (
    <div className="flex min-h-12">
      <div className={cn('flex min-w-0 flex-1', dim && 'opacity-55')}>
        {said?.hidesPorts ? null : (
          <span className={cn(PORT_NUMBERS_CLASS, 'self-center')}>
            {line.ports.slice(0, SHOWN_PORTS).map(port => <span key={port}>{port}</span>)}
            <MorePorts ports={line.ports.slice(SHOWN_PORTS)} />
          </span>
        )}
        {said ? <div className="min-w-0 flex-1 self-center py-1 pr-3">{said.words}</div> : <What line={line} />}
      </div>
      {action ? <div className="flex flex-none items-center pr-3">{action}</div> : null}
      {said ? null : <div className={cn('flex flex-none', dim && 'opacity-55')}><TimeAndHolder line={line} nowMs={nowMs} /></div>}
    </div>
  );
}
