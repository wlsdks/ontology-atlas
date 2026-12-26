const HOME = /^\/(?:Users\/(?!Shared(?:\/|$))[^/]+|home\/[^/]+)(?=\/|$)/;

/**
 * A folder path as a list shows it: the user's own home folder reads `~`, as Finder and shells write it.
 * `ownFolder` is one the person has open, for a path that an agent wrote: only the home that holds it
 * is theirs, and a path in anyone else's stays whole.
 */
export function displayFolderPath(path: string, ownFolder?: string | null): string {
  const home = HOME.exec(path)?.[0];
  if (home === undefined || (ownFolder !== undefined && HOME.exec(ownFolder ?? '')?.[0] !== home)) return path;
  return `~${path.slice(home.length)}`;
}
