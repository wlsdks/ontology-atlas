import { ArrowLeft, FolderOpen } from "lucide-react";
import { useFormatter, type useTranslations } from "use-intl";

import type { LibraryOriginalLink, VaultDoc } from "@/entities/docs-vault";
import { IconButton } from "@/shared/ui";
import { controlClass } from "@/shared/ui/control-class";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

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
export function WikiPageHeader({
  doc,
  originals,
  onOpenSource,
  onReveal,
  revealLabel,
  trailBack,
  sourceChanged,
  compactTop = false,
  missingOriginalNamedBelow = false,
  t,
}: {
  doc: VaultDoc;
  /** The sources this page cites, resolved against the folder by `buildLibraryPairing`. */
  originals: readonly LibraryOriginalLink[];
  onOpenSource: (path: string) => void;
  /** Shows the page's file in the file manager; null where the folder has no path on disk. */
  onReveal: (() => void) | null;
  revealLabel: string;
  /** The page a pressed link left from, while the reader stands on the linked one. */
  trailBack: { title: string; onPress: () => void } | null;
  /** A source this page cites changed after the page recorded its hash. */
  sourceChanged: boolean;
  /** A retained answer keeps its first lines high in a small window. */
  compactTop?: boolean;
  /** Set when the problem card below already names the missing cited file; the header then omits it. */
  missingOriginalNamedBelow?: boolean;
  t: ReturnType<typeof useTranslations<"library">>;
}) {
  const format = useFormatter();
  const shown = missingOriginalNamedBelow ? originals.filter((original) => original.state !== null) : originals;
  const status = wikiStatusLabel(typeof doc.frontmatter.status === "string" ? doc.frontmatter.status : null, t);
  const writer = writerLabel(typeof doc.frontmatter.created_by === "string" ? doc.frontmatter.created_by : null, t);
  const when = writtenAt(doc);

  return (
    <header
      data-testid="library-wiki-header"
      className={`mx-auto w-full max-w-[var(--measure-doc-column)] px-10 ${compactTop ? "pt-3" : "pb-2 pt-7"}`}
    >
      <div className="flex min-h-8 min-w-0 items-center gap-3">
        {trailBack ? (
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
        <p data-testid="library-wiki-file" title={`${doc.slug}.md`} className="min-w-0 flex-1 truncate font-mono text-label text-[color:var(--color-text-tertiary)]">
          {doc.slug}.md
        </p>
        {onReveal ? (
          <IconButton size="md" hoverInk="strong" hoverSurface="lift" label={revealLabel} data-testid="library-wiki-reveal" onClick={onReveal}>
            <FolderOpen size={ICON_SIZE.md} aria-hidden />
          </IconButton>
        ) : null}
      </div>
      <h2 className="mt-1 text-display font-[var(--font-weight-signature)] tracking-[var(--tracking-card)] text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]">
        {doc.title}
      </h2>
      <div data-testid="library-wiki-facts" className="mt-2 flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-body leading-body text-[color:var(--color-text-tertiary)]">
        {status ? <span data-testid="library-wiki-status">{status}</span> : null}
        {sourceChanged ? (
          <span data-testid="library-wiki-source-changed" className="text-[color:var(--color-status-warning)]">{t("wikiReader.changedBadge")}</span>
        ) : null}
        {writer ? <span>{writer}</span> : null}
        {when ? <time dateTime={when.toISOString()}>{format.dateTime(when, { dateStyle: "medium" })}</time> : null}
        {shown.length > 0 ? (
          <ul data-testid="library-wiki-sources" aria-label={t("wikiReader.citedSources")} className="contents">
            {shown.map((original) => (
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
      </div>
    </header>
  );
}
