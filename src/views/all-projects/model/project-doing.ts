import { shownName } from '@/shared/lib/projects-folder/shown-name';
import type { OpenProject, Opened } from '@/shared/contract/projects-folder';
import { projectAround } from '@/features/projects-folder';
import type { ChatWait } from '@/shared/lib/agent-chat/chat-waits';

/** What an agent does in a project, as far as Atlas knows. */
export type Doing = { kind: 'waits'; since: number } | { kind: 'works' };

/** O((waits + working) · projects). `working` are the folders an agent works in now. */
export function doingByProject(opened: Opened, waits: Iterable<ChatWait>, working: Iterable<string>): ReadonlyMap<string, Doing> {
  const doing = new Map<string, Doing>();
  for (const folder of working) {
    const project = projectAround(opened, folder);
    if (project) doing.set(project.path, { kind: 'works' });
  }
  for (const { folderRoot, since } of waits) {
    const project = projectAround(opened, folderRoot ?? null);
    if (!project) continue;
    const before = doing.get(project.path);
    // The one that has waited longest says how long it is.
    doing.set(project.path, { kind: 'waits', since: before?.kind === 'waits' ? Math.min(before.since, since) : since });
  }
  return doing;
}

const RANK = { waits: 0, works: 1 };

/** Who waits first, longest first, then who works, then the rest as the choice has them. */
export function inOrder(projects: readonly OpenProject[], doing: ReadonlyMap<string, Doing>): OpenProject[] {
  const rank = ({ path }: OpenProject) => {
    const does = doing.get(path);
    return does ? RANK[does.kind] : 2;
  };
  const since = ({ path }: OpenProject) => {
    const does = doing.get(path);
    return does?.kind === 'waits' ? does.since : 0;
  };
  return projects.toSorted((a, b) => rank(a) - rank(b) || since(a) - since(b));
}

/** What each is called where its name must say which one it is: the folder it lies in stands before a name that another has too. */
export function namesApart(projects: readonly OpenProject[]): ReadonlyMap<string, string> {
  const count = new Map<string, number>();
  for (const { name } of projects) count.set(name, (count.get(name) ?? 0) + 1);
  return new Map(projects.map(({ path, name, above }) => [path, shownName(above !== '' && count.get(name)! > 1 ? `${above}/${name}` : name)]));
}
