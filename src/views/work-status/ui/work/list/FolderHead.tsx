import type { HTMLAttributes, MouseEvent, Ref } from 'react';
import { ChevronDown, Ellipsis, Folder } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { IconButton, InlineEditable } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { StateGlyph } from '@/widgets/work-monitor';

import { ProjectSign } from '../ProjectSign';
import { FOCUS_CLASS } from '../work-classes';
import { folderKey, type ProjectFolder } from './project-folders';
import type { ProjectGroup } from './project-groups';

const SIGNS = 4;

interface FolderHeadProps {
  folder: ProjectFolder;
  groups: readonly ProjectGroup[];
  isFolded: boolean;
  /** The open row is in it, which it does not show while folded. */
  holdsOpen: boolean;
  waiting: number;
  working: number;
  isRenaming: boolean;
  isMenuOpen: boolean;
  /** What moves it among the folders, and what opens its menu by the pointer. */
  acts: HTMLAttributes<HTMLElement>;
  onFold: (event: MouseEvent) => void;
  onMenu: (opener: HTMLElement) => void;
  onRename: (name: string) => void;
  onRenamed: () => void;
  style?: { transform: string };
  className?: string;
  ref: Ref<HTMLDivElement>;
}

/** The name of a folder over its projects. Folded it shows their icons and says how many agents in it wait for the person, or else work. */
export function FolderHead({ folder: { id, name }, groups, isFolded, holdsOpen, waiting, working, isRenaming, isMenuOpen, acts, onFold, onMenu, onRename, onRenamed, style, className, ref }: FolderHeadProps) {
  const t = useTranslations('workStatus.startWork');
  const quiet = 'text-label leading-label text-[color:var(--color-text-secondary)]';
  const count = isFolded ? (waiting > 0 ? { glyph: 'waits', of: waiting } as const : working > 0 ? { glyph: 'works', of: working } as const : null) : null;
  return (
    <div ref={ref} style={style} className={cn('group/folder relative flex rounded-card', holdsOpen && isFolded && 'bg-[color:var(--color-overlay-3)]', className)}>
      <h3 className="flex min-w-0 flex-1">
        <button
          type="button"
          data-testid="work-folder"
          data-row-button={folderKey(id)}
          aria-expanded={!isFolded}
          aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown F2"
          title={name}
          {...acts}
          onClick={onFold}
          className={cn('flex min-w-0 flex-1 select-none items-center rounded-card pr-2 text-left text-[color:var(--color-text-primary)]', FOCUS_CLASS, isFolded ? 'h-10 gap-2 pl-1' : 'h-8 gap-1.5 pl-2')}
        >
          {isFolded ? (
            <span aria-hidden data-testid="work-folder-signs" className="grid size-7 flex-none grid-cols-2 place-content-center place-items-center gap-0.5 rounded-chip bg-[color:var(--color-overlay-3)]">
              {groups.slice(0, SIGNS).map((group) => <ProjectSign key={group.path} path={group.path} name={group.name} size="xs" />)}
            </span>
          ) : <Folder aria-hidden size={ICON_SIZE.md} className="flex-none text-[color:var(--color-text-tertiary)]" />}
          <span className={cn('grid min-w-0 flex-1 pr-7', isRenaming && 'invisible')}>
            <span className="truncate text-body leading-body font-[var(--font-weight-strong)]">{name}</span>
            {isFolded ? <span className={cn('truncate', quiet)}>{t('list.folderHolds', { count: groups.length })}</span> : null}
          </span>
          {count ? <span data-testid={`work-folder-${count.glyph}`} className={cn('flex flex-none items-center gap-1.5 tabular-nums', quiet, count.glyph === 'waits' && 'text-[color:var(--color-status-warning)]')}><span className="grid size-3.5"><StateGlyph glyph={count.glyph} /></span>{count.of}</span> : null}
          <ChevronDown aria-hidden size={ICON_SIZE.md} className={cn('flex-none text-[color:var(--color-text-tertiary)]', isFolded && '-rotate-90')} />
        </button>
      </h3>
      {isRenaming ? (
        <div className={cn('absolute right-7 z-1', isFolded ? 'left-9 top-2' : 'left-5.5 top-1')}>
          <InlineEditable value={name} editable startsOpen ariaLabel={t('list.renameFolder')} dataTestId="work-folder-name" onSave={onRename} onClosed={onRenamed} className="h-6 min-h-6 px-1.5 text-body leading-body text-[color:var(--color-text-primary)]" />
        </div>
      ) : null}
      {isRenaming ? null : <IconButton label={t('list.folderMenu', { folder: name })} title={t('list.folderMenu', { folder: name })} size="sm" data-testid="work-folder-menu" aria-haspopup="menu" aria-expanded={isMenuOpen} onClick={(event) => onMenu(event.currentTarget)} className={cn('absolute top-1/2 -translate-y-1/2', count ? 'right-16' : 'right-7', !isMenuOpen && 'opacity-0 transition-opacity focus-visible:opacity-100 group-focus-within/folder:opacity-100 group-hover/folder:opacity-100')}><Ellipsis size={ICON_SIZE.md} aria-hidden /></IconButton>}
    </div>
  );
}
