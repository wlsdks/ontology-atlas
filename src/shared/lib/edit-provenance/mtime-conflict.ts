/**
 * Whether a document on screen was changed by somebody else since it was opened: its version is another
 * one, and this session did not write that version. A write says nothing about versions after it, so it
 * accounts only for one as old as itself. For the line that says so; a form compares texts
 * (`useWordsOverFile`), and a save states the version it was made from.
 * `baseline`/`current` accept a `doc.mtime` number or a vault-doc freshness ISO string
 * (`docFreshnessIndex`): docs and the topology panel use different representations of one fact.
 */
export function hasUnaccountedMtimeChange(params: {
  baseline: number | string | null | undefined;
  current: number | string | null | undefined;
  /** When this session last wrote the document (`markSelfWrite`), marked once the write is done. */
  selfEditAtMs: number | null | undefined;
  /** Whether the app itself was writing the document at that moment: a Git act, an undo, an agent's turn. */
  wroteInAppAt?: (atMs: number) => boolean;
}): boolean {
  const { baseline, current, selfEditAtMs, wroteInAppAt } = params;
  if (baseline == null || current == null || baseline === current) return false;
  const changedAtMs = typeof current === "number" ? current : Date.parse(current);
  if (typeof selfEditAtMs === "number" && Math.floor(changedAtMs) <= selfEditAtMs) return false;
  return !wroteInAppAt?.(changedAtMs);
}
