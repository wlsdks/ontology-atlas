import { isListedWikiPage, type VaultDoc } from "@/entities/docs-vault";

/** Each content page's modified time by slug, so a turn's writes show as the stamps that moved. */
export function wikiRevisionStamp(docs: readonly VaultDoc[]): Map<string, number> {
  return new Map(
    docs
      .filter(isListedWikiPage)
      .map((doc) => [doc.slug, doc.mtime ?? 0] as const),
  );
}
