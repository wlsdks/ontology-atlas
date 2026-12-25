import type { Found, Project } from '@/shared/contract/projects-folder';
import { compareText, nameOrder } from '@/shared/lib/locale-text/text-order';

export const DAY_MS = 24 * 60 * 60 * 1000;
const RECENT_MS = 30 * DAY_MS;
/** A folder of this many projects, some of them worked on lately, reads as one product's: one row. */
const FOLDER_OF = 8;
const FOLDER_RECENT = 3;
/** More rows than this fold behind their count. */
export const OLDER_SHOWN = 8;

export type Row = { kind: 'project'; project: Project } | { kind: 'folder'; above: string; projects: readonly Project[] };

/** The list of the window. Until every project is read it is flat, in the order they were found. */
export type Arranged =
  | { kind: 'flat'; projects: readonly Project[] }
  | { kind: 'sorted'; recent: readonly Row[]; older: readonly Project[]; fetched: readonly Project[] };

export function workedAt(project: Project): number | null {
  return project.facts.kind === 'read' && project.facts.worked.kind === 'at' ? Date.parse(project.facts.worked.at) : null;
}

export const copyOf = (project: Project): string | null => (project.facts.kind === 'read' ? project.facts.copyOf : null);

const isFetched = (project: Project) => project.facts.kind === 'read' && project.facts.worked.kind === 'only-fetched';

/** Latest first, those without a date last, each by name. */
function byWork(locale: string) {
  const byName = nameOrder(locale);
  // Two without a date are as late as each other.
  const at = (project: Project) => workedAt(project) ?? Number.MIN_SAFE_INTEGER;
  return (a: Project, b: Project): number => at(b) - at(a) || byName(a.name, b.name) || compareText(a.path, b.path);
}

/**
 * `isHeld` while the pointer is over a list that was still read, and for good once the person chose in it:
 * a row that moved from under the pointer would be another project's, so the order they saw stays.
 */
export function arrange(found: Found, now: number, isHeld: boolean, locale: string): Arranged {
  const isRead = found.stage.kind === 'done' && found.projects.some((project) => project.facts.kind === 'read');
  if (isHeld || !isRead) return { kind: 'flat', projects: found.projects };

  const isRecent = (project: Project) => {
    const at = workedAt(project);
    return at !== null && now - at <= RECENT_MS;
  };
  const sorted = [...found.projects].sort(byWork(locale));
  const folders = foldersOfOneProduct(sorted, isRecent);
  const recent: Row[] = [];
  for (const project of sorted) {
    const together = folders.get(project.above);
    if (together === undefined) {
      if (isRecent(project)) recent.push({ kind: 'project', project });
    } else if (together[0] === project) recent.push({ kind: 'folder', above: project.above, projects: together });
  }
  const rest = sorted.filter((project) => !folders.has(project.above) && !isRecent(project));
  return { kind: 'sorted', recent, older: rest.filter((project) => !isFetched(project)), fetched: rest.filter(isFetched) };
}

function foldersOfOneProduct(projects: readonly Project[], isRecent: (project: Project) => boolean): Map<string, Project[]> {
  const byFolder = new Map<string, Project[]>();
  for (const project of projects) {
    if (project.above !== '') byFolder.set(project.above, [...(byFolder.get(project.above) ?? []), project]);
  }
  for (const [above, inside] of byFolder) {
    if (inside.length < FOLDER_OF || inside.filter(isRecent).length < FOLDER_RECENT) byFolder.delete(above);
  }
  return byFolder;
}

/** Those whose name, folder or language holds every word of `query`, latest first. */
export function matching(projects: readonly Project[], query: string, locale: string): Project[] {
  const words = query.normalize('NFC').toLowerCase().split(/\s+/).filter(Boolean);
  const isMatch = (project: Project) => {
    const language = project.facts.kind === 'read' ? (project.facts.language ?? '') : '';
    const text = `${project.name} ${project.above} ${language}`.normalize('NFC').toLowerCase();
    return words.every((word) => text.includes(word));
  };
  return projects.filter(isMatch).sort(byWork(locale));
}
