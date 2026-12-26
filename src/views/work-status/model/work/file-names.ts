export const lastNameOf = (path: string): string => path.split('/').at(-1) ?? path;

/** A file by its last name, with its folder before it where two of `paths` would read the same. */
export function shortNamesOf(paths: Iterable<string>): (path: string) => string {
  const count = new Map<string, number>();
  for (const path of new Set(paths)) count.set(lastNameOf(path), (count.get(lastNameOf(path)) ?? 0) + 1);
  return (path) => ((count.get(lastNameOf(path)) ?? 0) > 1 ? path.split('/').slice(-2).join('/') : lastNameOf(path));
}
