/** A folder path as a list shows it: the user's own home folder reads `~`, as Finder and shells write it. */
export function displayFolderPath(path: string): string {
  return path.replace(/^\/(?:Users\/(?!Shared(?:\/|$))[^/]+|home\/[^/]+)(?=\/|$)/, '~');
}
