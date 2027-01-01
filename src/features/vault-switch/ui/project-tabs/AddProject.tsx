import { useCallback, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Folder, FolderOpen, Plus } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { menuItemForKey } from '@/shared/lib/keyboard/menu-keys';
import { IconButton } from '@/shared/ui/controls/controls';
import { Tooltip } from '@/shared/ui/hints/tooltip';
import { cn } from '@/shared/lib/cn';
import { menuRow, menuRule, menuSurface } from '@/shared/ui/surfaces/menu-surface';
import { Surface } from '@/shared/ui/surfaces/surface';
import { transientSurface } from '@/shared/ui/surfaces/transient-surface';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { ProjectTabsState } from '../../model/ProjectTabsProvider';
import { ProjectLines, projectRow } from './ProjectLines';
import { useBarPopover } from './use-bar-popover';

/** The `+` after the tabs: the projects Atlas knows that have none, then the system's folder panel; that panel at once where it knows no other. */
export function AddProject({ projects, isNamed }: {
  projects: Pick<ProjectTabsState, 'others' | 'open' | 'pickFolder'>;
  /** Its words stand beside the plus, for a person who has not met a second tab yet. */
  isNamed: boolean;
}) {
  const t = useTranslations('atlasGit.projectTabs');
  const { isOpen, toggle, close, ref, surfaceRef, style } = useBarPopover();
  const hasOthers = projects.others.length > 0;
  const focusFirst = useCallback((item: HTMLButtonElement | null) => item?.focus({ preventScroll: true }), []);
  const choose = (then: () => void) => {
    ref.current?.querySelector('button')?.focus({ preventScroll: true });
    close();
    then();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const item = menuItemForKey(surfaceRef.current, event.key);
    if (item) {
      event.preventDefault();
      item.focus();
    } else if (event.key === 'Tab') close();
  };
  return (
    <div ref={ref} className="flex shrink-0">
      <Tooltip content={t('add')} side="bottom" description={null} showsWhen={() => !isNamed}>
        <IconButton
          label={t('add')}
          size="md"
          hoverSurface="lift"
          active={isOpen}
          aria-haspopup={hasOthers ? 'menu' : undefined}
          aria-expanded={hasOthers ? isOpen : undefined}
          data-testid="project-tab-add"
          onClick={(event) => (hasOthers || isOpen ? toggle(event.currentTarget) : projects.pickFolder())}
          className={cn(isNamed && 'w-auto gap-2 px-2.5 text-body')}
        >
          <Plus size={ICON_SIZE.md} aria-hidden />
          {isNamed ? <span aria-hidden>{t('add')}</span> : null}
        </IconButton>
      </Tooltip>
      {style ? createPortal(
        <Surface
          ref={surfaceRef}
          open={isOpen}
          origin="top left"
          role="menu"
          aria-label={t('add')}
          data-testid="project-tab-add-menu"
          {...transientSurface('menu')}
          style={style}
          className={cn('fixed z-50 flex flex-col', menuSurface('app'))}
        >
          <div className="flex min-h-0 flex-1 flex-col" onKeyDown={onKeyDown}>
            {hasOthers ? (
              <>
                <div className="min-h-0 overflow-y-auto [scrollbar-width:thin]">
                  {projects.others.map((project, index) => (
                    <button
                      key={project.key}
                      ref={index === 0 ? focusFirst : undefined}
                      type="button"
                      role="menuitem"
                      tabIndex={-1}
                      data-project={project.key}
                      onClick={() => choose(() => projects.open(project.key))}
                      className={projectRow()}
                    >
                      <Folder aria-hidden />
                      <ProjectLines project={project} />
                    </button>
                  ))}
                </div>
                <div className={menuRule('app')} aria-hidden />
              </>
            ) : null}
            <button
              ref={hasOthers ? undefined : focusFirst}
              type="button"
              role="menuitem"
              tabIndex={-1}
              data-testid="project-tab-pick"
              onClick={() => choose(projects.pickFolder)}
              className={menuRow('app', { className: 'shrink-0' })}
            >
              <FolderOpen aria-hidden />
              <span className="min-w-0 truncate">{t('pick')}</span>
            </button>
          </div>
        </Surface>,
        document.body,
      ) : null}
    </div>
  );
}
