import { useTranslations } from 'use-intl';

import type { OpenProject } from '@/shared/contract/projects-folder';
import { cn } from '@/shared/lib/cn';
import { displayFolderPath } from '@/shared/lib/vault-folder/display-folder-path';
import { shownName, shownPath } from '@/shared/lib/projects-folder/shown-name';
import { MiddleCutName } from '@/shared/ui/middle-cut-name/middle-cut-name';

import type { Doing } from '../model/project-doing';
import type { MapPlaces } from '../model/place-maps';
import type { SmallMapState } from '../model/use-small-maps';
import { SmallMap } from './SmallMap';

const MINUTE_MS = 60_000;

export interface ProjectCellProps {
  project: OpenProject;
  doing: Doing | undefined;
  map: SmallMapState;
  places: MapPlaces;
  /** Another project is called the same, so the folder it lies in is said too. */
  isNamedTwice: boolean;
  nowMs: number;
  isOpening: boolean;
  onOpen: () => void;
}

/** What is said under a name. Among many, only what a person would act on. */
function useSaid({ project, doing, map, places, nowMs }: Pick<ProjectCellProps, 'project' | 'doing' | 'map' | 'places' | 'nowMs'>): string | null {
  const t = useTranslations('projects.all');
  if (project.isGone) return t('gone');
  if (doing?.kind === 'waits') {
    const minutes = Math.floor(Math.max(0, nowMs - doing.since) / MINUTE_MS);
    if (minutes === 0) return t('waitsJust');
    return minutes < 60 ? t('waitsFor', { minutes }) : t('waitsHours', { hours: Math.floor(minutes / 60) });
  }
  if (doing) return t('works');
  if (places.isDense) return null;
  if (map.kind === 'no-map') return t('noMap');
  if (map.kind === 'too-large') return t('tooLarge');
  return map.kind === 'unread' ? t('unread') : null;
}

/** One open project: its map, its name and what goes on in it, as one press. */
export function ProjectCell({ project, doing, map, places, isNamedTwice, nowMs, isOpening, onOpen }: ProjectCellProps) {
  const t = useTranslations('projects.all');
  const said = useSaid({ project, doing, map, places, nowMs });
  const name = shownName(project.name);
  const waits = doing?.kind === 'waits';
  const line = cn('w-full truncate', places.isDense ? 'text-caption' : 'text-label leading-label');
  // Among many there is room for one line, and what goes on is the one to act on.
  const above = !(places.isDense && said) && isNamedTwice && project.above !== '' ? t('inFolder', { folder: shownPath(project.above) }) : null;
  return (
    <button
      type="button"
      data-testid="all-projects-project"
      data-doing={doing?.kind}
      data-gone={project.isGone || undefined}
      aria-disabled={project.isGone || undefined}
      title={displayFolderPath(project.path)}
      onClick={project.isGone ? undefined : onOpen}
      style={{ height: places.rowHeight }}
      className={cn(
        'group flex w-full min-w-0 flex-col items-center justify-center rounded-card px-2 text-center transition-colors',
        'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]',
        project.isGone ? 'cursor-default opacity-55' : 'hover:bg-[color:var(--color-overlay-1)] active:bg-[color:var(--color-overlay-2)]',
      )}
    >
      <SmallMap
        map={map}
        size={places.mapSize}
        waits={waits}
        className={cn('transition-transform duration-[var(--motion-base)] ease-[var(--motion-ease)] motion-reduce:transition-none', isOpening && 'scale-110')}
      />
      <span style={{ height: places.wordsHeight }} className="flex w-full min-w-0 flex-none flex-col pt-1">
        <span className="sr-only">{name}</span>
        <MiddleCutName
          path={name}
          keepEnd={6}
          wholeUpTo={14}
          isSaidAround
          testId="all-projects-name"
          className={cn(
            'w-full justify-center font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]',
            places.isDense ? 'text-label leading-label' : 'text-body-lg leading-body-lg',
          )}
        />
        {above ? <span className={cn(line, 'text-[color:var(--color-text-tertiary)]')}>{above}</span> : null}
        {said ? <span className={cn(line, waits ? 'text-[color:var(--color-status-warning)]' : 'text-[color:var(--color-text-tertiary)]')}>{said}</span> : null}
      </span>
    </button>
  );
}
