import { GitBranch } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { MiddleCut } from '@/shared/ui/middle-cut-name/middle-cut-name';
import { SessionTile, type MonitorSession } from '@/widgets/work-monitor';

import { HEIGHTS } from '../../model/ports-room';
import { FoldButton } from '../clean-up/FoldButton';
import { Box, rowClass, Strip } from '../frame/Box';
import { NumberChip, type Copier } from './copying';
import { awayClass, EMPHASIS, FOCUS, PORT_FACE, useRowStop } from './row-parts';

const BRANCH_END = 12;

/** A worktree and the free port that no other one is given. */
export interface NextPort {
  worktreeId: string;
  name: string;
  branch: string | null;
  /** `null`: not read yet, or none was found. */
  port: number | null;
  /** At work there now. */
  sessions: readonly MonitorSession[];
  /** The first port of each server that runs there now. */
  servers: readonly number[];
}

/** The address of a server that runs, which opens its row. */
export function RunningServer({ port, onOpen }: { port: number; onOpen: (port: number) => void }) {
  const t = useTranslations('thisComputer.ports');
  return (
    <button type="button" data-testid="ports-next-running" onClick={() => onOpen(port)} className={cn(FOCUS, 'group flex min-w-0 items-baseline gap-2 rounded-micro')}>
      <span className={cn(PORT_FACE, 'truncate text-[color:var(--color-text-secondary)] group-hover:text-[color:var(--color-text-primary)] group-hover:underline')}>{`localhost:${port}`}</span>
      <span className="flex-none text-body leading-body text-[color:var(--color-text-tertiary)]">{t('isRunning')}</span>
    </button>
  );
}

/** Who works in it, else its branch. */
function InIt({ sessions, branch }: Pick<NextPort, 'sessions' | 'branch'>) {
  const first = sessions[0];
  if (first === undefined) return branch === null ? null : <span title={branch} className="flex min-w-0 font-terminal text-code text-[color:var(--color-text-tertiary)]"><MiddleCut name={branch} keepEnd={BRANCH_END} wholeUpTo={BRANCH_END + 12} /></span>;
  return (
    <>
      {sessions.map(({ key, number, hue }) => <SessionTile key={key} number={number} hue={hue} size={20} />)}
      <span title={sessions.map(({ name }) => name).join(', ')} className="truncate text-body leading-body text-[color:var(--color-text-secondary)]">{first.name}</span>
    </>
  );
}

interface NextPortsProps {
  next: readonly NextPort[];
  /** How many more there are than stand while folded. */
  behind: number;
  isUnfolded: boolean;
  onToggle: () => void;
  columns: 1 | 2;
  openPort: number | null;
  isAway: (ports: readonly number[], words: readonly (string | null)[]) => boolean;
  onOpen: (port: number) => void;
  copier: Copier;
  isFolded: boolean;
}

/** One port for each worktree, so that two servers never ask for the same. */
export function NextPorts({ next, behind, isUnfolded, onToggle, columns, openPort, isAway, onOpen, copier, isFolded }: NextPortsProps) {
  const t = useTranslations('thisComputer.ports');
  const stopOf = useRowStop(next.map(({ worktreeId }) => worktreeId), next.find(({ port }) => port !== null && port === openPort)?.worktreeId);
  if (next.length === 0) return null;
  const isWhole = columns === 1;
  const rows = Array.from({ length: Math.ceil(next.length / columns) }, (_, index) => next.slice(index * columns, (index + 1) * columns));
  const cell = ({ worktreeId, name, branch, port, sessions, servers }: NextPort) => {
    const away = isAway(port === null ? [] : [port], [name]);
    const isOpen = port !== null && port === openPort;
    const chip = port === null ? null : <NumberChip port={port} copier={copier} className={isWhole ? undefined : 'ml-61'} />;
    return (
      <div key={worktreeId} data-testid="ports-next-port" className={cn(rowClass({ isOpen, canPress: true }), 'flex items-center', !isWhole && 'max-w-1/2', awayClass(away))}>
        <button type="button" {...stopOf(worktreeId)} data-away={away || undefined} aria-current={isOpen || undefined} aria-disabled={port === null || undefined} onClick={() => port !== null && onOpen(port)} className={cn('absolute! inset-0 rounded-panel text-left', isWhole ? 'computer-columns' : 'flex items-center pl-5', FOCUS)}>
          <span className="[grid-area:sign]"><GitBranch aria-hidden className={cn('mx-0.5 size-4 flex-none text-[color:var(--color-text-tertiary)]', !isWhole && 'mr-3')} /></span>
          <span title={name} className={cn('truncate text-body-lg leading-body-lg text-[color:var(--color-text-primary)] [grid-area:name]', EMPHASIS, !isWhole && 'max-w-46')}>{name}</span>
          {isWhole ? <span className="flex min-w-0 items-center gap-2 pr-2 [grid-column:fact/memory] [grid-row:1] @max-[860px]/list:[grid-area:fact]"><InIt sessions={sessions} branch={branch} /></span> : null}
        </button>
        {isWhole ? (
          <div className="computer-columns pointer-events-none w-full">
            <span className="flex min-w-0 items-center gap-5 [grid-area:lane] *:pointer-events-auto">
              {chip}
              {servers.map((each) => <RunningServer key={each} port={each} onOpen={onOpen} />)}
            </span>
          </div>
        ) : chip}
      </div>
    );
  };
  return (
    <>
      <Strip label={t('next')} note={t('nextNote')} />
      <Box tone="raised" rows={rows.length + (behind > 0 ? 1 : 0)} heights={HEIGHTS[isFolded && isWhole ? 'folded' : 'full'].next} label={t('next')} testId="ports-next">
        {rows.map((row) => <li key={row[0]!.worktreeId} className="flex min-h-0 flex-1">{row.map(cell)}</li>)}
        {behind === 0 ? null : <li className={cn(rowClass(), 'flex items-center pl-12.5')}><FoldButton behind={behind} isUnfolded={isUnfolded} onToggle={onToggle} testId="ports-next-more" /></li>}
      </Box>
    </>
  );
}
