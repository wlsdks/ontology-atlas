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
  /** Its name where that says which one it is, with the folder it lies in where another is called the same. */
  apart: string;
  nowMs: number;
  isOpening: boolean;
  onOpen: () => void;
}

function useWaited(isShort: boolean): (forMs: number) => string {
  const t = useTranslations('projects.all');
  return (forMs) => {
    const minutes = Math.floor(Math.max(0, forMs) / MINUTE_MS);
    if (minutes === 0) return t(isShort ? 'justShort' : 'waitsJust');
    if (minutes < 60) return t(isShort ? 'forShort' : 'waitsFor', { minutes });
    return t(isShort ? 'hoursShort' : 'waitsHours', { hours: Math.floor(minutes / 60) });
  };
}

/** What goes on in it, or why it has no map here; `null` where its map says all. */
function useSaid({ project, doing, map, places, nowMs }: Pick<ProjectCellProps, 'project' | 'doing' | 'map' | 'places' | 'nowMs'>): string | null {
  const t = useTranslations('projects.all');
  const waited = useWaited(places.isDense);
  if (project.isGone) return t('gone');
  if (doing) return doing.kind === 'waits' ? waited(nowMs - doing.since) : t('works');
  if (map.kind === 'no-map') return t('noMap');
  if (map.kind === 'too-large') return t(places.isDense ? 'tooLargeShort' : 'tooLarge');
  return map.kind === 'unread' ? t('unread') : null;
}

/** One open project: its map, its name and what goes on in it, as one press. */
export function ProjectCell({ project, doing, map, places, apart, nowMs, isOpening, onOpen }: ProjectCellProps) {
  const t = useTranslations('projects.all');
  const said = useSaid({ project, doing, map, places, nowMs });
  const own = shownName(project.name);
  // Among many there is one line under a name, so the folder stands before it.
  const name = places.isDense ? apart : own;
  const waits = doing?.kind === 'waits';
  const saidInk = waits ? 'text-[color:var(--color-status-warning)]' : doing || project.isGone ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-tertiary)]';
  const line = cn('w-full truncate', places.isDense ? 'text-caption' : 'text-label leading-label');
  const above = !places.isDense && apart !== own ? t('inFolder', { folder: shownPath(project.above) }) : null;
  return (
    <button
      type="button"
      data-testid="all-projects-project"
      data-path={project.path}
      data-doing={doing?.kind}
      data-gone={project.isGone || undefined}
      aria-disabled={project.isGone || undefined}
      title={displayFolderPath(project.path)}
      onClick={project.isGone ? undefined : onOpen}
      style={{ height: places.rowHeight }}
      className={cn(
        'group flex w-full min-w-0 flex-col items-center justify-center rounded-card px-2 text-center transition-colors',
        'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]',
        project.isGone ? 'cursor-default' : 'hover:bg-[color:var(--color-overlay-1)] active:bg-[color:var(--color-overlay-2)]',
      )}
    >
      <SmallMap
        map={map}
        size={places.mapSize}
        waits={waits}
        isGone={project.isGone}
        className={cn('transition-transform duration-[var(--motion-base)] ease-[var(--motion-ease)] motion-reduce:transition-none', isOpening && 'scale-110')}
      />
      <span style={{ height: places.wordsHeight }} className="flex w-full min-w-0 flex-none flex-col pt-1">
        <span className="sr-only">{name}</span>
        <span className={cn('flex w-full justify-center font-[var(--font-weight-emphasis)]', project.isGone ? 'text-[color:var(--color-text-tertiary)]' : 'text-[color:var(--color-text-primary)]', places.isDense ? 'text-label leading-label' : 'text-body-lg leading-body-lg')}>
          {name === own ? null : <span aria-hidden className="min-w-0 truncate text-[color:var(--color-text-secondary)]">{shownPath(project.above)}/</span>}
          <MiddleCutName path={own} keepEnd={6} wholeUpTo={14} isSaidAround testId="all-projects-name" />
        </span>
        {above ? <span className={cn(line, 'text-[color:var(--color-text-tertiary)]')}>{above}</span> : null}
        {said ? <span className={cn(line, saidInk)}>{said}</span> : null}
      </span>
    </button>
  );
}
