import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { useFormatter, type useTranslations } from "use-intl";

import type { LibraryOriginalLink, VaultDoc } from "@/entities/docs-vault";
import { controlClass } from "@/shared/ui/control-class";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { ownSourceOf } from "@/shared/lib/library/citation-words";
import { MiddleCutName } from "@/shared/ui/middle-cut-name/middle-cut-name";
import { DocumentHead } from "@/widgets/docs-vault";

import { writtenBy, type LibraryLabelT } from "../../lib/wiki/writer-label";
import { EarlierAnswers, type AnswerLink } from "../questions/EarlierAnswers";

/** The day the page records it was written: `compiled_at`, else the file's own time. */
function writtenAt(doc: VaultDoc): Date | null {
  const recorded = doc.frontmatter.compiled_at;
  const value = typeof recorded === "string" ? Date.parse(recorded) : Number.NaN;
  if (Number.isFinite(value)) return new Date(value);
  return doc.mtime ? new Date(doc.mtime) : null;
}

const FACT_LINK =
  "text-body leading-body text-[color:var(--color-text-secondary)] underline decoration-[color:var(--color-border-strong)] underline-offset-4";
/** A long file name keeps its end, where the date and the extension are. */
const ORIGINAL_NAME_END = 14;

/**
 * The page's file, its title, and its facts: who wrote it and how far it is, the day, then the
 * original it stands for and how many other sources it was read with, whose names the foot lists. A
 * page with no original of its own, such as an answer, counts its sources beside the day.
 */
export function WikiPageHeader({ doc, originals, onOpenSource, onShowSources, actions, trailBack, isDraft = false, earlier = null, t }: {
  doc: VaultDoc;
  /** The sources this page cites, resolved against the folder by `buildLibraryPairing`. */
  originals: readonly LibraryOriginalLink[];
  onOpenSource: (path: string) => void;
  /** Brings the foot's list of sources into view. */
  onShowSources: () => void;
  /** What the person may do with the file. */
  actions: ReactNode;
  /** The page a pressed link left from, while the reader stands on the linked one. */
  trailBack: { title: string; onPress: () => void } | null;
  /** A new answer that is on no disk yet: it has no file to name and was written just now. */
  isDraft?: boolean;
  /** The answers this one took the place of, newest first. */
  earlier?: { answers: readonly AnswerLink[]; onOpen: (slug: string) => void } | null;
  t: ReturnType<typeof useTranslations<"library">>;
}) {
  const format = useFormatter();
  const ownPath = ownSourceOf(doc.slug, originals.map((original) => original.path));
  const own = originals.find((original) => original.path === ownPath) ?? null;
  const others = originals.length - (own ? 1 : 0);
  const when = writtenAt(doc);

  const othersLink = others > 0 ? (
    <button
      type="button"
      data-testid="library-wiki-sources"
      onClick={onShowSources}
      className={controlClass({ shape: "link", tone: "secondary", hoverInk: "strong", className: `flex-none ${FACT_LINK}` })}
    >
      {own ? t("wikiReader.otherSources", { count: others }) : t("wikiReader.sources", { count: others })}
    </button>
  ) : null;

  return (
    <DocumentHead
      path={isDraft ? null : `${doc.slug}.md`}
      unsaved={t("answers.band.unsaved")}
      title={doc.title}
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
      origin={own ? (
        <>
          <span className="flex min-w-0 items-center gap-1">
            <span className="flex-none">{t("wikiReader.original")}</span>
            {own.state === null ? (
              <span title={t("wiki.originalMissing", { name: own.name })} data-testid={`library-wiki-source-missing-${own.path}`} className="min-w-0 truncate line-through">
                {own.name}
              </span>
            ) : (
              <button
                type="button"
                data-testid={`library-wiki-source-${own.path}`}
                onClick={() => onOpenSource(own.path)}
                className={controlClass({ shape: "link", tone: "secondary", hoverInk: "strong", className: `min-w-0 ${FACT_LINK}` })}
              >
                <MiddleCutName path={own.path} keepEnd={ORIGINAL_NAME_END} testId="library-wiki-original-name" />
              </button>
            )}
          </span>
          {othersLink}
        </>
      ) : null}
      testIds={{ head: "library-wiki-header", path: "library-wiki-file", title: "library-wiki-title", facts: "library-wiki-facts" }}
    >
      <span data-testid="library-wiki-status" className="min-w-0 truncate">
        {writtenBy(doc.frontmatter.created_by, doc.frontmatter.status, t as LibraryLabelT)}
      </span>
      {when ? <time dateTime={when.toISOString()}>{isDraft ? t("answers.band.justNow") : format.dateTime(when, { dateStyle: "medium" })}</time> : null}
      {own ? null : othersLink}
      {earlier && earlier.answers.length > 0 ? <EarlierAnswers {...earlier} className={FACT_LINK} t={t} /> : null}
    </DocumentHead>
  );
}
