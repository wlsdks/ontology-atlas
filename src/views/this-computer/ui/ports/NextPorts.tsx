import { GitBranch } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';

import { Box, rowClass, Strip } from '../frame/Box';
import { NumberChip, type Copier } from './copying';
import { awayClass, EMPHASIS, FOCUS, useRowStop } from './row-parts';

const HEIGHTS = { least: 40, most: 50 };

/** A free port that no other worktree is given. */
export interface NextPort {
  worktreeId: string;
  name: string;
  port: number;
}

/** One port for each worktree, so that two servers never ask for the same. */
export function NextPorts({ next, openPort, isAway, onOpen, copier, isFolded }: { next: readonly NextPort[]; openPort: number | null; isAway: (ports: readonly number[], words: readonly (string | null)[]) => boolean; onOpen: (port: number) => void; copier: Copier; isFolded: boolean }) {
  const t = useTranslations('thisComputer.ports');
  const stopOf = useRowStop(next.map(({ worktreeId }) => worktreeId), next.find(({ port }) => port === openPort)?.worktreeId);
  if (next.length === 0) return null;
  const perRow = isFolded ? 1 : 2;
  const rows = Array.from({ length: Math.ceil(next.length / perRow) }, (_, index) => next.slice(index * perRow, (index + 1) * perRow));
  return (
    <>
      <Strip label={t('next')} note={t('nextNote')} />
      <Box tone="raised" rows={rows.length} heights={HEIGHTS} label={t('next')} testId="ports-next">
        {rows.map((row) => (
          <li key={row[0]!.worktreeId} className="flex min-h-0 flex-1">
            {row.map(({ worktreeId, name, port }) => {
              const away = isAway([port], [name]);
              const isOpen = port === openPort;
              return (
                <div key={worktreeId} data-testid="ports-next-port" className={cn(rowClass({ isOpen, canPress: true }), 'flex items-center', perRow === 2 && 'max-w-1/2', awayClass(away))}>
                  <button type="button" {...stopOf(worktreeId)} data-away={away || undefined} aria-current={isOpen || undefined} onClick={() => onOpen(port)} className={cn('absolute! inset-0 flex items-center gap-2.5 rounded-panel pl-5 text-left', FOCUS)}>
                    <GitBranch aria-hidden className="mx-0.5 size-4 flex-none text-[color:var(--color-text-tertiary)]" />
                    <span title={name} className={cn('max-w-46 truncate text-body-lg leading-body-lg text-[color:var(--color-text-primary)]', EMPHASIS)}>{name}</span>
                  </button>
                  <NumberChip port={port} copier={copier} className="ml-61" />
                </div>
              );
            })}
          </li>
        ))}
      </Box>
    </>
  );
}
