import type { Project } from '../model/project';

/**
 * `display_<locale>` when present, else the canonical `title`/`name`, so every screen names a
 * project by the same word the map draws. The canonical name still identifies the document.
 */
export function projectDisplayName(
  project: Pick<Project, 'name' | 'displayNames'>,
  locale: string,
): string {
  const display = project.displayNames?.[locale]?.trim();
  return display && display.length > 0 ? display : project.name;
}

export function projectHasDisplayName(
  project: Pick<Project, 'displayNames'>,
  locale: string,
): boolean {
  const display = project.displayNames?.[locale]?.trim();
  return Boolean(display && display.length > 0);
}
