import type { ReactNode } from 'react';
import { Check, FolderGit2, SlidersHorizontal } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useDismissibleMenu } from '@/shared/lib/overlays/use-dismissible-menu';
import { IconButton, Surface } from '@/shared/ui';
import { menuRow, menuRule, menuSurface } from '@/shared/ui/surfaces/menu-surface';
import { transientSurface } from '@/shared/ui/surfaces/transient-surface';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { hiddenProjects, listGrouping, listShowsOutside, listShowsResting, taskOrder } from './list-view';
import type { ProjectGroup } from './project-groups';

/** Over the projects: how the list stands and what it shows, and the way to another folder. */
export function ListHead({ projects, onChooseFolder }: { projects: readonly Pick<ProjectGroup, 'path' | 'name'>[]; onChooseFolder: () => void }) {
  const t = useTranslations('workStatus.startWork');
  const { open, setOpen, ref } = useDismissibleMenu({ closeOnFocusAway: true });
  const grouping = listGrouping.use();
  const showsResting = listShowsResting.use();
  const showsOutside = listShowsOutside.use();
  const order = taskOrder.use();
  const hidden = hiddenProjects.use();
  return (
    <div ref={ref} className="relative mx-2 flex h-8 flex-none items-center gap-0.5 pl-3 pr-1">
      <h2 className="mr-auto text-label leading-label text-[color:var(--color-text-tertiary)]">{t('list.projects')}</h2>
      <IconButton label={t('list.options')} title={t('list.options')} size="sm" data-testid="work-list-options" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}><SlidersHorizontal size={ICON_SIZE.md} aria-hidden /></IconButton>
      <IconButton label={t('list.changeFolder')} title={t('list.changeFolder')} size="sm" data-testid="work-change-folder" onClick={onChooseFolder}><FolderGit2 size={ICON_SIZE.md} aria-hidden /></IconButton>
      {/* Beside the list, so that what a press changes is seen as it changes. */}
      <Surface open={open} origin="top left" role="menu" aria-label={t('list.options')} data-testid="work-list-menu" {...transientSurface('anchored')} className={cn(menuSurface('raised'), 'atlas-scroll-quiet absolute left-[calc(100%+14px)] top-0 z-20 max-h-[70vh] w-64 overflow-y-auto')}>
        <GroupLabel>{t('list.groupBy')}</GroupLabel>
        <Choice role="menuitemradio" isOn={grouping === 'project'} onPress={() => listGrouping.write('project')}>{t('list.byProject')}</Choice>
        <Choice role="menuitemradio" isOn={grouping === 'state'} onPress={() => listGrouping.write('state')}>{t('list.byState')}</Choice>
        <div role="separator" className={menuRule('app')} />
        <GroupLabel>{t('list.taskOrder')}</GroupLabel>
        <Choice role="menuitemradio" isOn={order === 'waiting'} onPress={() => taskOrder.write('waiting')}>{t('list.waitingFirst')}</Choice>
        <Choice role="menuitemradio" isOn={order === 'newest'} onPress={() => taskOrder.write('newest')}>{t('list.newestFirst')}</Choice>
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
        <Choice role="menuitemcheckbox" isOn={showsResting} onPress={() => listShowsResting.write(!showsResting)}>{t('list.resting')}</Choice>
        <Choice role="menuitemcheckbox" isOn={showsOutside} onPress={() => listShowsOutside.write(!showsOutside)}>{t('elsewhere')}</Choice>
      </Surface>
    </div>
  );
}

const GroupLabel = ({ children }: { children: ReactNode }) => <p className="px-2.5 pb-1 pt-1.5 text-label leading-label text-[color:var(--color-text-tertiary)]">{children}</p>;

function Choice({ role, isOn, title, onPress, children }: { role: 'menuitemradio' | 'menuitemcheckbox'; isOn: boolean; title?: string; onPress: () => void; children: ReactNode }) {
  return (
    <button type="button" role={role} aria-checked={isOn} title={title} onClick={onPress} className={menuRow('app')}>
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {isOn ? <Check aria-hidden /> : null}
    </button>
  );
}
