import type { ReactNode } from 'react';
import { FolderPlus, SlidersHorizontal } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useDismissibleMenu } from '@/shared/lib/overlays/use-dismissible-menu';
import { IconButton, Surface } from '@/shared/ui';
import { menuRow, menuRule, menuSurface } from '@/shared/ui/surfaces/menu-surface';
import { transientSurface } from '@/shared/ui/surfaces/transient-surface';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { AddProject } from './AddProject';
import { hiddenProjects, listGrouping, listShowsOutside, putAwayAfter, taskOrder } from './list-view';
import type { ProjectGroup } from './project-groups';
import { Choice } from './SortMenu';

/** Over the projects: how the list stands and what it shows, and what adds one. */
export function ListHead({ projects, onAdd, onNewFolder }: { projects: readonly Pick<ProjectGroup, 'path' | 'name' | 'isOpen'>[]; onAdd: (path: string) => void; /** Absent where the list shows no folders. */ onNewFolder?: () => void }) {
  const t = useTranslations('workStatus.startWork');
  const { open, setOpen, ref } = useDismissibleMenu({ closeOnFocusAway: true });
  const grouping = listGrouping.use();
  const putsAway = putAwayAfter.use();
  const showsOutside = listShowsOutside.use();
  const order = taskOrder.use();
  const hidden = hiddenProjects.use();
  return (
    <div ref={ref} className="relative mx-2 flex h-8 flex-none items-center gap-0.5 pl-3 pr-1">
      <h2 className="mr-auto text-label leading-label text-[color:var(--color-text-tertiary)]">{t('list.projects')}</h2>
      <IconButton label={t('list.options')} title={t('list.options')} size="sm" data-testid="work-list-options" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}><SlidersHorizontal size={ICON_SIZE.md} aria-hidden /></IconButton>
      <AddProject shown={projects.filter(({ path, isOpen }) => isOpen && !hidden.includes(path))} onAdd={onAdd} />
      {/* Beside the list, so that what a press changes is seen as it changes. */}
      <Surface open={open} origin="top left" role="menu" aria-label={t('list.options')} data-testid="work-list-menu" {...transientSurface('anchored')} className={cn(menuSurface('raised'), 'atlas-scroll-quiet absolute left-[calc(100%+14px)] top-0 z-20 max-h-[70vh] w-64 overflow-y-auto')}>
        <GroupLabel>{t('list.groupBy')}</GroupLabel>
        <Choice role="menuitemradio" isOn={grouping === 'project'} onPress={() => listGrouping.write('project')}>{t('list.byProject')}</Choice>
        <Choice role="menuitemradio" isOn={grouping === 'state'} onPress={() => listGrouping.write('state')}>{t('list.byState')}</Choice>
        {onNewFolder ? (
          <button type="button" role="menuitem" data-testid="work-new-folder" onClick={() => { setOpen(false); onNewFolder(); }} className={menuRow('app')}><FolderPlus aria-hidden /><span className="min-w-0 flex-1 truncate">{t('list.newFolder')}</span></button>
        ) : null}
        <div role="separator" className={menuRule('app')} />
        <GroupLabel>{t('list.taskOrder')}</GroupLabel>
        <Choice role="menuitemradio" isOn={order === 'waiting'} onPress={() => taskOrder.write('waiting')}>{t('list.waitingFirst')}</Choice>
        <Choice role="menuitemradio" isOn={order === 'newest'} onPress={() => taskOrder.write('newest')}>{t('list.newestFirst')}</Choice>
        <div role="separator" className={menuRule('app')} />
        <GroupLabel>{t('list.putAway')}</GroupLabel>
        {putAwayAfter.values.map((after) => <Choice key={after} role="menuitemradio" isOn={putsAway === after} onPress={() => putAwayAfter.write(after)}>{t(`list.putAwayAfter.${after}`)}</Choice>)}
        <div role="separator" className={menuRule('app')} />
        {projects.length > 1 || projects.some(({ path }) => hidden.includes(path)) ? (
          <>
            <GroupLabel>{t('list.shownProjects')}</GroupLabel>
            {projects.map(({ path, name }) => <Choice key={path} role="menuitemcheckbox" isOn={!hidden.includes(path)} title={path} onPress={() => hiddenProjects.toggle(path)}>{name}</Choice>)}
            <p className="px-2.5 pb-1.5 pt-1 text-label leading-label text-[color:var(--color-text-tertiary)]">{t('list.hiddenComesBack')}</p>
            <div role="separator" className={menuRule('app')} />
          </>
        ) : null}
        <GroupLabel>{t('list.show')}</GroupLabel>
        <Choice role="menuitemcheckbox" isOn={showsOutside} onPress={() => listShowsOutside.write(!showsOutside)}>{t('elsewhere')}</Choice>
      </Surface>
    </div>
  );
}

const GroupLabel = ({ children }: { children: ReactNode }) => <p className="px-2.5 pb-1 pt-1.5 text-label leading-label text-[color:var(--color-text-tertiary)]">{children}</p>;
