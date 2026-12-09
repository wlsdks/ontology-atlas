/**
 * Which changed file the reader shows: the one the person picked while it is still changed, else
 * the first whose lines changed (a new document has none to mark), else the first.
 *
 * Complexity: O(p + h) for p changed files and h parsed diff files, through one set of the
 * paths that have changed lines.
 */
export function shownPendingPath(
  paths: readonly string[],
  picked: string | null,
  hunks: readonly { path: string; lines: readonly unknown[] }[],
): string | null {
  if (picked && paths.includes(picked)) return picked;
  const withLines = new Set(hunks.filter((hunk) => hunk.lines.length > 0).map((hunk) => hunk.path));
  return paths.find((path) => withLines.has(path)) ?? paths[0] ?? null;
}
