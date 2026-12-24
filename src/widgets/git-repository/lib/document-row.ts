import { spelled } from "./document-name";

/**
 * The changed file that is `document`, a path under the open folder. The folder's own place in the
 * repository decides; where a link hides that place, the one file whose path ends so.
 */
export function rowOfDocument<Row extends { path: string }>(rows: readonly Row[], document: string, repoRoot: string | null, vaultPath: string): Row | undefined {
  const is = (wanted: string) => ({ path }: Row) => spelled(path) === spelled(wanted);
  if (vaultPath === repoRoot) return rows.find(is(document));
  if (repoRoot && vaultPath.startsWith(`${repoRoot}/`)) {
    return rows.find(is(`${vaultPath.slice(repoRoot.length + 1)}/${document}`));
  }
  const ending = rows.filter(({ path }) => spelled(path) === spelled(document) || spelled(path).endsWith(`/${spelled(document)}`));
  return ending.length === 1 ? ending[0] : undefined;
}
