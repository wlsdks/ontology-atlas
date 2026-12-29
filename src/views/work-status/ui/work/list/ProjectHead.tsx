import { ChevronDown, Plus } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { IconButton } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { StateGlyph } from '../StateGlyph';
import { FOCUS_CLASS } from '../work-classes';
import type { ProjectGroup } from './project-groups';

/** The name over a project's rows, which folds them. While they are folded it says how many of them wait for the person. */
export function ProjectHead({ group: { path, name, isOpen }, isFolded, waiting, onFold, onNew }: { group: ProjectGroup; isFolded: boolean; waiting: number; onFold: () => void; onNew: () => void }) {
  const t = useTranslations('workStatus.startWork');
  return (
    <div className="group/project mx-2 flex h-8 items-center rounded-card pr-1 transition-colors hover:bg-[color:var(--color-overlay-2)]">
      <h3 className="min-w-0 flex-1">
        <button type="button" data-testid="work-project-name" title={path} aria-expanded={!isFolded} aria-label={t(isFolded ? 'list.unfold' : 'list.fold', { project: name })} onClick={onFold} className={cn('flex h-8 w-full items-center gap-2.5 rounded-card px-3 text-left text-body leading-body font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]', FOCUS_CLASS)}>
          <ChevronDown size={ICON_SIZE.md} aria-hidden className={cn('flex-none text-[color:var(--color-text-tertiary)] transition-transform duration-[var(--motion-fast)] motion-reduce:transition-none', isFolded && '-rotate-90')} />
          <span className="truncate">{name}</span>
          {isFolded && waiting > 0 ? <span data-testid="work-project-waits" className="ml-auto flex flex-none items-center gap-1.5 text-label leading-label tabular-nums text-[color:var(--color-status-warning)]"><span className="grid size-3.5"><StateGlyph glyph="waits" /></span>{waiting}</span> : null}
        </button>
      </h3>
      {isOpen ? (
        <IconButton label={t('list.newIn', { project: name })} title={t('list.newIn', { project: name })} size="sm" data-testid="work-project-new" data-new-worktree onClick={onNew} className="flex-none opacity-0 focus-visible:opacity-100 group-focus-within/project:opacity-100 group-hover/project:opacity-100">
          <Plus size={ICON_SIZE.md} aria-hidden />
        </IconButton>
      ) : null}
    </div>
  );
}
