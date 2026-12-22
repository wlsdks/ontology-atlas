export const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** One file's name for a sentence that ends in "and N more". */
export function firstAndMore(paths: readonly string[]): { name: string; more: number } {
  return { name: nameOf(paths[0] ?? ""), more: Math.max(0, paths.length - 1) };
}

/** The first `most` names in a row, and how many files they leave out. Two of one name are told apart by their paths. */
export function namesOf(paths: readonly string[], most: number): { names: string; more: number } {
  const all = paths.map(nameOf);
  const names = paths.slice(0, most).map((path, index) => (all.indexOf(all[index]!) === all.lastIndexOf(all[index]!) ? all[index]! : path));
  return { names: names.join(", "), more: Math.max(0, paths.length - most) };
}
