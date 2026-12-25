import type { OpenProject } from '@/shared/contract/projects-folder';
import { shownName } from '@/shared/lib/projects-folder/shown-name';

/** What each is called where its name must say which one it is: the folder it lies in stands before a name that another has too. */
export function namesApart(projects: readonly OpenProject[]): ReadonlyMap<string, string> {
  const count = new Map<string, number>();
  for (const { name } of projects) count.set(name, (count.get(name) ?? 0) + 1);
  return new Map(projects.map(({ path, name, above }) => [path, shownName(above !== '' && count.get(name)! > 1 ? `${above}/${name}` : name)]));
}
