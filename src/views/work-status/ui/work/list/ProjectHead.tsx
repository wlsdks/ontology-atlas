import type { HTMLAttributes, MouseEvent } from 'react';
import { ChevronDown, Plus, SquareTerminal } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { IconButton } from '@/shared/ui';
import { MiddleCut } from '@/shared/ui/middle-cut-name/middle-cut-name';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { StateGlyph } from '../StateGlyph';
import { FOCUS_CLASS } from '../work-classes';
import type { ProjectGroup } from './project-groups';
import { StemStart } from './Stem';

/** Of the row of a project's own folder, for the key that leaves its terminal. */
export const folderRowKey = (project: string): string => `folder:${project}`;

interface ProjectHeadProps {
  group: ProjectGroup;
  /** Of its own folder; `null` where there is none, `undefined` until it is read. */
  branch: string | null | undefined;
  /** Its own folder fills the page. */
  isShown: boolean;
  isFolded: boolean;
  /** The open row is one of its own, which a folded project does not show. */
  holdsOpen: boolean;
  waiting: number;
  working: number;
  onOpen: (event: MouseEvent) => void;
  /** What moves it among the others, by the pointer and the keys. Absent where it has no place of its own to move from. */
  moves?: HTMLAttributes<HTMLElement>;
  /** Absent where it has no rows under it. */
  onFold?: () => void;
  onNew: () => void;
}

/** A project's name over the branch its own folder is on: a press opens that folder's terminals. While its rows are folded it says how many of them wait for the person, or else work. */
export function ProjectHead({ group: { path, name, isOpen, rows }, branch, isShown, isFolded, holdsOpen, waiting, working, moves, onOpen, onFold, onNew }: ProjectHeadProps) {
  const t = useTranslations('workStatus.startWork');
  const isLit = isShown || (isFolded && holdsOpen);
  const quiet = isLit ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-tertiary)]';
  const words = (
    <>
      <span aria-hidden className="grid size-7 flex-none place-items-center rounded-chip bg-[color:var(--color-overlay-3)] text-body leading-body font-[var(--font-weight-strong)]">
        {[...name][0]?.toUpperCase()}
      </span>
      <span className="grid min-w-0">
        <span data-testid="work-project-name" className="flex min-w-0 text-body-lg leading-body font-[var(--font-weight-strong)]"><MiddleCut name={name} keepEnd={8} wholeUpTo={20} /></span>
        {/* Its place is kept until it is read, so that the name does not move. */}
        {isFolded ? <span data-testid="work-project-count" className={cn('h-4 truncate text-label leading-label', quiet)}>{t('list.tasks', { count: rows.length })}</span>
          : !isOpen ? <span className={cn('h-4 truncate text-label leading-label', quiet)}>{t('list.notOpen')}</span>
          : branch === null ? null
          : <span className={cn('flex h-4 min-w-0 items-center gap-1 font-terminal text-code leading-label', quiet)}>{branch ? <SquareTerminal aria-hidden size={ICON_SIZE.sm} className="flex-none" /> : null}<MiddleCut name={branch ?? ''} keepEnd={10} wholeUpTo={22} /></span>}
      </span>
    </>
  );
  const place = 'flex h-12 min-w-0 flex-1 items-center gap-2 pl-2 text-left text-[color:var(--color-text-primary)]';
  return (
    <div className={cn('group/head relative flex items-center gap-0.5 rounded-panel pr-1.5 transition-colors', isLit ? 'bg-[color:var(--color-overlay-3)]' : isOpen && 'hover:bg-[color:var(--color-overlay-2)]')}>
      {onFold && !isFolded ? <StemStart /> : null}
      <h3 className="flex min-w-0 flex-1">
        {isOpen ? (
          <button type="button" data-testid="work-project-row" data-row-button={folderRowKey(path)} aria-current={isShown || undefined} title={t('list.openFolder', { path })} aria-keyshortcuts={moves ? 'Alt+ArrowUp Alt+ArrowDown' : undefined} {...moves} onClick={onOpen} className={cn(place, 'select-none rounded-panel', FOCUS_CLASS)}>{words}</button>
        ) : <span title={path} {...moves} className={cn(place, 'select-none')}>{words}</span>}
      </h3>
      {isFolded && waiting > 0 ? <span data-testid="work-project-waits" className="flex flex-none items-center gap-1.5 text-label leading-label tabular-nums text-[color:var(--color-status-warning)]"><span className="grid size-3.5"><StateGlyph glyph="waits" /></span>{waiting}</span> : null}
      {isFolded && waiting === 0 && working > 0 ? <span data-testid="work-project-works" className={cn('flex flex-none items-center gap-1.5 text-label leading-label tabular-nums', quiet)}><span className="grid size-3.5"><StateGlyph glyph="works" /></span>{working}</span> : null}
      {onFold ? (
        <IconButton label={t(isFolded ? 'list.unfold' : 'list.fold', { project: name })} title={t(isFolded ? 'list.unfold' : 'list.fold', { project: name })} size="sm" data-testid="work-project-fold" aria-expanded={!isFolded} onClick={onFold} className={cn('flex-none', !isFolded && 'opacity-0 transition-opacity focus-visible:opacity-100 group-focus-within/head:opacity-100 group-hover/head:opacity-100')}>
          <ChevronDown size={ICON_SIZE.md} aria-hidden className={cn('text-[color:var(--color-text-tertiary)] transition-transform duration-[var(--motion-fast)] motion-reduce:transition-none', isFolded && '-rotate-90')} />
        </IconButton>
      ) : null}
      {isOpen ? (
        <IconButton label={t('list.newIn', { project: name })} title={t('list.newIn', { project: name })} size="sm" data-testid="work-project-new" data-new-worktree onClick={onNew} className="flex-none"><Plus size={ICON_SIZE.md} aria-hidden /></IconButton>
      ) : null}
    </div>
  );
}
