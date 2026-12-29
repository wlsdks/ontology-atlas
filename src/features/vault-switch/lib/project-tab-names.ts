const LONGEST_WHOLE = 22;
const KEPT_START = 11;
const KEPT_END = 10;

export interface NamedProject {
  name: string;
  path: string;
}

/** Cut in the middle, so that names that differ only at their end stay apart. */
export function tabLabel(name: string): string {
  const signs = Array.from(name);
  if (signs.length <= LONGEST_WHOLE) return name;
  return `${signs.slice(0, KEPT_START).join('')}…${signs.slice(-KEPT_END).join('')}`;
}

/** The folders above the one the project is called after: its map may lie in a folder of the project. */
function foldersAbove({ name, path }: NamedProject): string[] {
  const folders = path.split(/[\\/]/).filter(Boolean);
  const named = folders.lastIndexOf(name);
  return folders.slice(0, named === -1 ? -1 : named);
}

/** The whole name of each project: equal ones take as many folders above them as tell them apart. O(n² · depth). */
export function projectNames(projects: readonly NamedProject[]): string[] {
  return projects.map((project) => {
    const above = foldersAbove(project);
    const namesakes = projects.filter((other) => other !== project && other.name === project.name).map(foldersAbove);
    if (namesakes.length === 0) return project.name;
    const lead = (folders: readonly string[], count: number) => folders.slice(-count).join('/');
    let count = 1;
    while (count < above.length && namesakes.some((other) => lead(other, count) === lead(above, count))) count += 1;
    return [...above.slice(-count), project.name].join('/');
  });
}
