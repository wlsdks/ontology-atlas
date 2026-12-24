/**
 * The changed file that is `document`, a path under the open folder. The folder's own place in the
 * repository decides; where a link hides that place, the one file whose path ends so.
 */
export function rowOfDocument<Row extends { path: string }>(rows: readonly Row[], document: string, repoRoot: string | null, vaultPath: string): Row | undefined {
  if (vaultPath === repoRoot) return rows.find(({ path }) => path === document);
  if (repoRoot && vaultPath.startsWith(`${repoRoot}/`)) {
    const wanted = `${vaultPath.slice(repoRoot.length + 1)}/${document}`;
    return rows.find(({ path }) => path === wanted);
  }
  const ending = rows.filter(({ path }) => path === document || path.endsWith(`/${document}`));
  return ending.length === 1 ? ending[0] : undefined;
}
