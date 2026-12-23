import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { useFormatter, type useTranslations } from "use-intl";

import type { LibraryOriginalLink, VaultDoc } from "@/entities/docs-vault";
import { controlClass } from "@/shared/ui/control-class";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { DocumentHead } from "@/widgets/docs-vault";

import { wikiStatusLabel, writerLabel } from "../../lib/wiki/writer-label";

/** The day the page records it was written: `compiled_at`, else the file's own time. */
function writtenAt(doc: VaultDoc): Date | null {
  const recorded = doc.frontmatter.compiled_at;
  const value = typeof recorded === "string" ? Date.parse(recorded) : Number.NaN;
  if (Number.isFinite(value)) return new Date(value);
  return doc.mtime ? new Date(doc.mtime) : null;
}

/** A source of this page, on the facts line: the measure under a link that opens it. */
const SOURCE_LINK =
  "min-w-0 max-w-full text-[color:var(--color-text-secondary)] underline decoration-[color:var(--color-border-strong)] underline-offset-4 [overflow-wrap:anywhere]";

/**
 * The page's file, its title, then one line of facts: its state, who wrote it and when, and each
 * source it cites as a press that opens it. A cited file not in this folder is struck through, not a
 * door, since a press would open a pane about nothing.
 */
export function WikiPageHeader({ doc, originals, onOpenSource, actions, trailBack, compactTop = false, t }: {
  doc: VaultDoc;
  /** The sources this page cites, resolved against the folder by `buildLibraryPairing`. */
  originals: readonly LibraryOriginalLink[];
  onOpenSource: (path: string) => void;
  /** What the person may do with the file. */
  actions: ReactNode;
  /** The page a pressed link left from, while the reader stands on the linked one. */
  trailBack: { title: string; onPress: () => void } | null;
  /** A retained answer keeps its first lines high in a small window. */
  compactTop?: boolean;
  t: ReturnType<typeof useTranslations<"library">>;
}) {
  const format = useFormatter();
  const status = wikiStatusLabel(typeof doc.frontmatter.status === "string" ? doc.frontmatter.status : null, t);
  const writer = writerLabel(typeof doc.frontmatter.created_by === "string" ? doc.frontmatter.created_by : null, t);
  const when = writtenAt(doc);

  return (
    <DocumentHead
      path={`${doc.slug}.md`}
      title={doc.title}
      className={compactTop ? "pt-3" : undefined}
      isFactsWrapping
      actions={actions}
      before={trailBack ? (
        <button
          type="button"
          onClick={trailBack.onPress}
          data-testid="library-reader-trail-back"
          title={trailBack.title}
          className={controlClass({ shape: "link", tone: "default", hoverInk: "strong", className: "flex-none gap-1.5" })}
        >
          <ArrowLeft size={ICON_SIZE.sm} aria-hidden />
          {t("wikiReader.back")}
        </button>
      ) : null}
      testIds={{ head: "library-wiki-header", path: "library-wiki-file", title: "library-wiki-title", facts: "library-wiki-facts" }}
    >
      {status ? <span data-testid="library-wiki-status">{status}</span> : null}
      {writer ? <span>{writer}</span> : null}
      {when ? <time dateTime={when.toISOString()}>{format.dateTime(when, { dateStyle: "medium" })}</time> : null}
      {originals.length > 0 ? (
        <ul data-testid="library-wiki-sources" aria-label={t("wikiReader.citedSources")} className="contents">
          {originals.map((original) => (
            <li key={original.path} className="min-w-0 max-w-full">
              {original.state === null ? (
                <span
                  data-testid={`library-wiki-source-missing-${original.path}`}
                  title={t("wiki.originalMissing", { name: original.name })}
                  className="line-through [overflow-wrap:anywhere]"
                >
                  {original.name}
                </span>
              ) : (
                <button
                  type="button"
                  data-testid={`library-wiki-source-${original.path}`}
                  title={original.path}
                  onClick={() => onOpenSource(original.path)}
                  className={controlClass({ shape: "link", tone: "secondary", hoverInk: "strong", className: SOURCE_LINK })}
                >
                  {original.name}
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </DocumentHead>
  );
}
