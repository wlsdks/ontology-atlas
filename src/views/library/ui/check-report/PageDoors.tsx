import { controlClass } from "@/shared/ui/control-class";

/**
 * The door is the row's whole ability, so it takes the brightest interactive ink. `px-1.5` keeps the
 * 2px inset focus ring off the glyphs; the paragraph's `-ml-1.5` gives it back to the column.
 */
export function PageDoors({
  pages,
  pageTitle,
  suffixes,
  onOpenPage,
}: {
  pages: readonly string[];
  /** The page's own title, which is the name every other list of pages shows. */
  pageTitle?: (slug: string) => string | undefined;
  /** Appended after the last page: a line number per collapsed row, or a provenance word. */
  suffixes?: readonly string[];
  onOpenPage: (slug: string) => void;
}) {
  // A dot ends the item before it, so a line that wraps never opens on a lone one.
  const last = pages.length + (suffixes?.length ?? 0) - 1;
  return (
    <p className="-ml-1.5 mt-1 flex flex-wrap items-center gap-x-1 gap-y-1 text-label leading-label text-[color:var(--color-text-quaternary)]">
      {pages.map((slug, pageIndex) => (
        <span key={slug} className="inline-flex items-center gap-x-1">
          <button
            type="button"
            data-testid="library-finding-page"
            title={`${slug}.md`}
            onClick={() => onOpenPage(slug)}
            className={controlClass({
              shape: "link",
              size: "lg",
              tone: "strong",
              className:
                "px-1.5 text-left underline decoration-[color:var(--color-indigo-line-a40)] underline-offset-2 hover:decoration-[color:var(--color-indigo-accent)]",
            })}
          >
            {pageTitle?.(slug) ?? slug.replace(/^wiki\//, "")}
          </button>
          {pageIndex < last ? <span aria-hidden>·</span> : null}
        </span>
      ))}
      {(suffixes ?? []).map((suffix, suffixIndex) => (
        <span key={`${suffixIndex}-${suffix}`} className="inline-flex items-center gap-x-1">
          <span>{suffix}</span>
          {pages.length + suffixIndex < last ? <span aria-hidden>·</span> : null}
        </span>
      ))}
    </p>
  );
}
