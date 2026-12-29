import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';

import type { PortLine } from './port-lines';
import { PORT_AGE_CLASS, PORT_COLUMNS_CLASS } from './port-row';
import { PortNumbers } from './PortNumbers';
import { FolderName, ScriptName } from './ServerNames';
import { useOpenFor } from './use-open-for';

/** The folder and what runs there; without a folder to name, the script and its kind, or the program alone. */
function What({ line: { folder, script, name, tool } }: { line: PortLine }) {
  const t = useTranslations('workStatus.load.tool');
  const program = name ?? t(tool);
  const scriptName = script && <ScriptName script={script} className="font-mono" />;
  const programName = <span title={program} className="truncate">{program}</span>;
  const lead = folder ? <FolderName folder={folder} /> : (scriptName ?? programName);
  const beside = folder ? (scriptName ?? programName) : scriptName && programName;
  return (
    <div className="flex min-w-0 items-baseline gap-2">
      <div className="flex min-w-0 font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{lead}</div>
      {beside ? <div className="flex min-w-0 flex-1 text-label leading-label text-[color:var(--color-text-tertiary)]">{beside}</div> : null}
    </div>
  );
}

/** What stands in the bar in place of the server's own words. */
export interface SaidOfServer {
  words: ReactNode;
  /** The words name the ports themselves. */
  hidesPorts: boolean;
}

/** A server on one line: what it is, its ports, how long it has run and what can be done with it. */
export function ServerBar({ line, said, dim, action, nowMs }: { line: PortLine; said: SaidOfServer | null; dim: boolean; action: ReactNode; nowMs: number }) {
  const openFor = useOpenFor();
  const faded = dim && 'opacity-55';
  return (
    <div className={PORT_COLUMNS_CLASS}>
      <div className={cn('min-w-0', said?.hidesPorts ? 'col-span-3' : null, faded)}>{said ? <div className="whitespace-normal py-1">{said.words}</div> : <What line={line} />}</div>
      {said?.hidesPorts ? null : (
        <>
          <span className={cn('min-w-0', faded)}><PortNumbers ports={line.ports} /></span>
          <span className={cn(PORT_AGE_CLASS, faded)}>{said || line.startedAtMs === null ? null : openFor(line.startedAtMs, nowMs)}</span>
        </>
      )}
      <div className="flex justify-end">{action}</div>
    </div>
  );
}
