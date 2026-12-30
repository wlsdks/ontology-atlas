import { useId } from 'react';
import { Folder } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { homeShort } from '@/shared/lib/work-status/home-short';
import { Select } from '@/shared/ui/fields/select';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { TaskProjects } from '../../../model/work/task-projects';
import { FilePath } from '../FilePath';
import { ProjectSign } from '../ProjectSign';
import { FOCUS_CLASS } from '../work-classes';

/** From here on they stand in a list. */
const MOST_TILES = 4;
const OTHER = 'other';
const folderIcon = <Folder size={ICON_SIZE.lg} aria-hidden className="flex-none text-[color:var(--color-text-tertiary)]" />;

/** The card names the project already, so beside it stands where that is. */
const folderAround = (path: string) => path.slice(0, Math.max(1, path.lastIndexOf('/')));

/** Under the sentence, where several projects are open and none was chosen. */
export function PickProject({ projects: { open }, onChoose }: { projects: TaskProjects; onChoose: (path: string) => void }) {
  const t = useTranslations('workStatus.startWork');
  const labelId = useId();
  return (
    <div data-testid="work-box-projects" className="mt-7">
      <p id={labelId} className="pb-2 pt-0.5 text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t('project')}</p>
      {open.length > MOST_TILES ? (
        <Select size="lg" icon={folderIcon} ariaLabelledby={labelId} data-testid="work-box-project" value="" placeholder={t('pickProject')} options={open.map(({ path, name }) => ({ value: path, label: name }))} onChange={onChoose} />
      ) : (
        <div role="group" aria-labelledby={labelId} className="grid grid-cols-2 gap-x-3 gap-y-2">
          {open.map(({ path, name }) => (
            <button key={path} type="button" data-testid="work-box-project" title={path} onClick={() => onChoose(path)} className={cn('flex h-10.5 min-w-0 items-center gap-2.5 rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)] px-3.25 text-left text-body leading-body transition-colors hover:border-[color:var(--color-border-strong)]', FOCUS_CLASS)}>
              <ProjectSign path={path} name={name} size="sm" />
              <span className="min-w-0 flex-none truncate font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{name}</span>
              <FilePath path={homeShort(folderAround(path))} className="ml-auto text-label leading-label text-[color:var(--color-text-tertiary)]" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Beside the title: where the worktree is made, and the way to another project or folder. */
export function ProjectInHead({ place, name, projects, isLocked, onChoose, onChooseFolder, className }: { place: string | null; name: string; projects: TaskProjects | null; isLocked: boolean; onChoose: (path: string) => void; onChooseFolder?: () => void; className?: string }) {
  const t = useTranslations('workStatus.startWork');
  const ofFolder = useTranslations('codeFolder');
  if (projects ? place === null : place === null && !onChooseFolder) return null;
  const options = projects
    ? projects.open.map(({ path, name }) => ({ value: path, label: name }))
    : [...(place === null ? [] : [{ value: place, label: name }]), ...(onChooseFolder ? [{ value: OTHER, label: ofFolder(place === null ? 'pickerTitle' : 'chooseOther') }] : [])];
  return (
    <Select
      quiet
      size="md"
      icon={place === null ? folderIcon : <ProjectSign path={place} name={name} size="sm" />}
      className={cn('min-w-0 max-w-70', className)}
      ariaLabel={t('project')}
      data-testid={projects ? 'work-box-project' : 'work-status-choose'}
      disabled={isLocked}
      value={place ?? ''}
      placeholder={ofFolder('pickerTitle')}
      options={options}
      onChange={(path) => (path === OTHER ? onChooseFolder?.() : path !== place && onChoose(path))}
    />
  );
}
