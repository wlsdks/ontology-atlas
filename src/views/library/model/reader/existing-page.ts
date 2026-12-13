import type { LibraryWikiPage } from "@/entities/docs-vault";
import { humanPageSlug } from "@/features/library";

const folded = (value: string) => value.normalize("NFC").trim().toLowerCase();

/** The listed slug a path names: a disk that ignores case or Unicode form holds one file for both. */
export function listedSlug(slug: string, listed: Iterable<string>): string | null {
  const wanted = folded(slug);
  for (const one of listed) if (folded(one) === wanted) return one;
  return null;
}

/**
 * The page a new title runs into. `file`: the new page would be that file, which a different title
 * can also name ("C++" and "C" are both `wiki/c`). `title`: another file already carries the title.
 */
export function existingPageFor(
  title: string,
  pages: readonly Pick<LibraryWikiPage, "slug" | "title">[],
): { by: "file" | "title"; slug: string; title: string } | null {
  if (folded(title) === "") return null;
  const slug = listedSlug(humanPageSlug(title), pages.map((page) => page.slug));
  const sameFile = slug === null ? undefined : pages.find((page) => page.slug === slug);
  if (sameFile) return { by: "file", slug: sameFile.slug, title: sameFile.title };
  const sameTitle = pages.find((page) => folded(page.title) === folded(title));
  return sameTitle ? { by: "title", slug: sameTitle.slug, title: sameTitle.title } : null;
}
