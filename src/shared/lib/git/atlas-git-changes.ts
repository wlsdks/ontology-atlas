/**
 * Mirrors the change summary of `src-tauri/src/git/changes.rs`; `atlas-git-summary.contract.test.ts`
 * pins the fixtures the Rust unit tests also run. The panel's input arrives classified by Rust.
 */

export type AtlasGitChangeStatus = "added" | "modified" | "deleted" | "renamed";

/**
 * The minimal shape the summary formula needs — satisfied by the Rust IPC's
 * `ChangeEntry` (camelCase).
 */
export interface AtlasGitChangeLike {
  status: AtlasGitChangeStatus | string;
  kind?: string | null;
  slug: string;
}

export interface AtlasGitStatusCounts {
  added: number;
  modified: number;
  deleted: number;
  renamed: number;
  total: number;
}

export function countChangesByStatus(
  changes: readonly AtlasGitChangeLike[],
): AtlasGitStatusCounts {
  const counts = { added: 0, modified: 0, deleted: 0, renamed: 0, total: changes.length };
  for (const change of changes) {
    if (change.status === "added") counts.added += 1;
    else if (change.status === "deleted") counts.deleted += 1;
    else if (change.status === "renamed") counts.renamed += 1;
    else counts.modified += 1;
  }
  return counts;
}

/**
 * The snapshot summary line, e.g. `ontology snapshot: +2 concepts, ~1 updated
 * (capabilities/foo, elements/bar, +1)`.
 */
export function formatSnapshotSummary(changes: readonly AtlasGitChangeLike[]): string {
  const { added, modified, deleted, renamed } = countChangesByStatus(changes);

  const parts: string[] = [];
  if (added > 0) parts.push(`+${added} concept${added === 1 ? "" : "s"}`);
  if (modified > 0) parts.push(`~${modified} updated`);
  if (renamed > 0) parts.push(`→${renamed} renamed`);
  if (deleted > 0) parts.push(`-${deleted} removed`);

  const headline =
    parts.length > 0
      ? `ontology snapshot: ${parts.join(", ")}`
      : "ontology snapshot: no concept changes";

  const slugs = changes.map((c) => c.slug);
  const shown = slugs.slice(0, 3);
  const overflow = slugs.length - shown.length;
  const slugText =
    shown.length > 0 ? ` (${shown.join(", ")}${overflow > 0 ? `, +${overflow}` : ""})` : "";

  return `${headline}${slugText}`;
}
