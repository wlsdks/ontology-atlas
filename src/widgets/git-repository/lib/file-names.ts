export const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

export const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));

/** What stands beside each file's name, by its path: the last part of its folder, or all of it where another file here would read the same. */
export function foldersBeside(paths: readonly string[]): ReadonlyMap<string, string> {
  const last = (path: string) => nameOf(folderOf(path));
  const read = new Map<string, number>();
  const readsAs = (path: string) => `${last(path)}/${nameOf(path)}`;
  for (const path of paths) read.set(readsAs(path), (read.get(readsAs(path)) ?? 0) + 1);
  return new Map(paths.map((path) => [path, read.get(readsAs(path)) === 1 ? last(path) : folderOf(path)]));
}

/** One file's name for a sentence that ends in "and N more". */
export function firstAndMore(paths: readonly string[]): { name: string; more: number } {
  return { name: nameOf(paths[0] ?? ""), more: Math.max(0, paths.length - 1) };
}

/** The first `most` names in a row, and how many files they leave out. Two of one name are told apart by their paths. */
export function namesOf(paths: readonly string[], most: number): { names: string[]; more: number } {
  const all = paths.map(nameOf);
  const names = paths.slice(0, most).map((path, index) => (all.indexOf(all[index]!) === all.lastIndexOf(all[index]!) ? all[index]! : path));
  return { names, more: Math.max(0, paths.length - most) };
}
