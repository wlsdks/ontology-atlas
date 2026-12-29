import { useId, useRef, useState, type KeyboardEvent, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Folder, Search } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { controlClass } from '@/shared/ui/control-class';
import { Input } from '@/shared/ui/fields/input';
import { menuRowNote, menuSurface } from '@/shared/ui/surfaces/menu-surface';
import { Surface } from '@/shared/ui/surfaces/surface';
import { transientSurface } from '@/shared/ui/surfaces/transient-surface';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { ProjectTabsState, TabProject } from '../../model/ProjectTabsProvider';
import { ProjectLines, projectRow } from './ProjectLines';
import { useBarPopover } from './use-bar-popover';

const PRESS = controlClass({ shape: 'row', size: 'sm', hoverSurface: 'lift', className: 'h-7 w-auto shrink-0 gap-2 px-3 py-0 whitespace-nowrap tabular-nums' });

/** What the press takes in the row, with the widest number it can say. */
export function MoreProjectsWidth({ ref, count }: { ref: Ref<HTMLSpanElement>; count: number }) {
  const t = useTranslations('atlasGit.projectTabs');
  return <span ref={ref} aria-hidden className={cn(PRESS, 'invisible absolute left-0')}>{t('more', { count })}<ChevronDown size={ICON_SIZE.sm} /></span>;
}

/** The tabs the row has no room for; typing finds any project that Atlas knows. */
export function MoreProjects({ hidden, projects }: { hidden: readonly TabProject[]; projects: Pick<ProjectTabsState, 'tabs' | 'others' | 'open'> }) {
  const t = useTranslations('atlasGit.projectTabs');
  const { isOpen, toggle, close, ref, surfaceRef, style } = useBarPopover();
  return (
    <div ref={ref} className="flex shrink-0">
      <button type="button" aria-haspopup="dialog" aria-expanded={isOpen} data-testid="project-tabs-more" onClick={(event) => toggle(event.currentTarget)} className={cn(PRESS, isOpen && 'bg-[color:var(--color-overlay-2)] text-[color:var(--color-text-primary)]')}>
        {t('more', { count: hidden.length })}
        <ChevronDown size={ICON_SIZE.sm} aria-hidden />
      </button>
      {style ? createPortal(
        <Surface
          ref={surfaceRef}
          open={isOpen}
          origin="top left"
          // eslint-disable-next-line no-restricted-syntax -- a non-modal popover around a combobox; Dialog's scrim and focus trap would block the page beside it
          role="dialog"
          aria-label={t('list')}
          data-testid="project-tabs-more-list"
          {...transientSurface('anchored')}
          style={style}
          className={cn('fixed z-50 flex flex-col', menuSurface('app'))}
        >
          <ProjectFinder
            hidden={hidden}
            projects={projects}
            onOpen={(key) => {
              ref.current?.querySelector('button')?.focus({ preventScroll: true });
              close();
              projects.open(key);
            }}
          />
        </Surface>,
        document.body,
      ) : null}
    </div>
  );
}

function ProjectFinder({ hidden, projects: { tabs, others }, onOpen }: { hidden: readonly TabProject[]; projects: Pick<ProjectTabsState, 'tabs' | 'others'>; onOpen: (key: string) => void }) {
  const t = useTranslations('atlasGit.projectTabs');
  const listId = useId();
  const list = useRef<HTMLUListElement>(null);
  const [typed, setTyped] = useState('');
  const [marked, setMarked] = useState(0);
  const words = typed.trim().toLowerCase();
  const found = words === '' ? hidden : [...tabs, ...others].filter(({ name, path }) => name.toLowerCase().includes(words) || path.toLowerCase().includes(words));
  const at = Math.min(marked, found.length - 1);
  const mark = (next: number) => {
    setMarked(next);
    list.current?.querySelector(`[data-option="${next}"]`)?.scrollIntoView({ block: 'nearest' });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (isImeComposing(event)) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (found.length > 0) mark(Math.min(found.length - 1, Math.max(0, at + (event.key === 'ArrowDown' ? 1 : -1))));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (found[at]) onOpen(found[at].key);
    }
  };
  return (
    <>
      <div className="relative shrink-0">
        <Search aria-hidden size={ICON_SIZE.md} className="pointer-events-none absolute top-1/2 left-2.5 z-1 -translate-y-1/2 text-[color:var(--color-text-tertiary)]" />
        <Input
          autoFocus
          type="text"
          size="sm"
          role="combobox"
          aria-expanded
          aria-controls={listId}
          aria-activedescendant={found.length > 0 ? `${listId}-${at}` : undefined}
          aria-label={t('find')}
          placeholder={t('find')}
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value);
            setMarked(0);
            list.current?.scrollTo({ top: 0 });
          }}
          onKeyDown={onKeyDown}
          className="[&_input]:pl-8"
        />
      </div>
      <ul ref={list} id={listId} role="listbox" aria-label={t('list')} className="mt-1 min-h-0 overflow-y-auto [scrollbar-width:thin]">
        {found.map((project, index) => (
          <li
            key={project.key}
            id={`${listId}-${index}`}
            role="option"
            aria-selected={index === at}
            data-option={index}
            data-project={project.key}
            onPointerMove={() => setMarked(index)}
            onClick={() => onOpen(project.key)}
            className={cn(projectRow(index === at), 'cursor-default')}
          >
            <Folder aria-hidden />
            <ProjectLines project={project} />
          </li>
        ))}
        {found.length === 0 ? <li role="presentation" className={cn('px-2.5 py-2', menuRowNote('app'))}>{t('none')}</li> : null}
      </ul>
    </>
  );
}
