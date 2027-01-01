import { isListedWikiPage, type VaultDoc } from "@/entities/docs-vault";

/** Each content page's modified time by slug, so a turn's writes show as the stamps that moved. */
export function wikiRevisionStamp(docs: readonly VaultDoc[]): Map<string, number> {
  return new Map(
    docs
      .filter(isListedWikiPage)
      .map((doc) => [doc.slug, doc.mtime ?? 0] as const),
  );
}

/**
 * `seen`, the folder as the app last read it, with the pages whose writing the turn's own steps show. The last
 * of them may stand in the folder before the app has read it again.
 */
export function withPagesWritten(
  before: ReadonlyMap<string, number>,
  seen: ReadonlyMap<string, number>,
  paths: readonly string[],
  at: number,
): Map<string, number> {
  const after = new Map(seen);
  for (const path of paths) {
    const slug = path.replace(/\.md$/, "");
    if (!after.has(slug) || after.get(slug) === before.get(slug)) after.set(slug, at);
  }
  return after;
}
