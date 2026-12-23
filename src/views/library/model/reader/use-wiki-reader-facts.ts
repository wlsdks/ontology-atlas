import { useCallback, useMemo } from "react";
import { useTranslations } from "use-intl";

import type { LibraryOriginalLink, VaultDoc } from "@/entities/docs-vault";
import { isReplacedAnswer } from "@/features/library";
import type { LibraryPage } from "@/shared/lib/open-vault/library-protocol";
import { changedSinceWritten, pageNeighbours, readerLinkTargets, recordedSourceHashes } from "./wiki-reader-facts";

/**
 * What the open page's reader knows about it from the listing in memory: link titles, the pages
 * and concepts around it, and which of its sources changed after it was written. Opening a page
 * reads no other page.
 */
export function useWikiReaderFacts({ docs, locale, page, describes, originals, hashes, pagesBySlug }: {
  docs: readonly VaultDoc[];
  locale: string;
  page: VaultDoc | null;
  /** The concepts the page's `describes:` names that exist, by slug. */
  describes: readonly string[];
  originals: readonly LibraryOriginalLink[];
  /** The sha256 of each source's bytes as last measured, by path. */
  hashes: ReadonlyMap<string, string>;
  pagesBySlug: ReadonlyMap<string, LibraryPage>;
}) {
  const t = useTranslations("library");
  const linkTargets = useMemo(() => readerLinkTargets(
    docs, locale, (slug) => isReplacedAnswer(pagesBySlug.get(slug)), (title) => t("wikiReader.earlierAnswer", { title }),
  ), [docs, locale, pagesBySlug, t]);
  const neighbours = useMemo(
    () => (page ? pageNeighbours(page.slug, docs, linkTargets, describes, locale) : null),
    [describes, docs, linkTargets, locale, page],
  );
  const recorded = useMemo(() => recordedSourceHashes(page?.frontmatter ?? {}), [page]);
  const recordedHash = useCallback((path: string) => recorded.get(path.normalize("NFC")) ?? null, [recorded]);
  const sourceChangedSince = useCallback(
    (path: string) => changedSinceWritten(recordedHash(path), hashes.get(path)),
    [hashes, recordedHash],
  );
  const changedSources = useMemo(
    () => originals.filter((original) => sourceChangedSince(original.path)),
    [originals, sourceChangedSince],
  );
  return { linkTargets, neighbours, recordedHash, changedSources };
}
