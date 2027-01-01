import { useMemo } from "react";
import type { useTranslations } from "use-intl";

import { formatSourceBytes, type LibrarySourceRow, type LibraryWriteUpLink } from "@/entities/docs-vault";
import { useLibraryAnswer, type LibraryUiModel, type TakeBackImport } from "@/features/library";
import { parseNativeError } from "@/shared/lib/desktop-shell/native-error";
import { DRAWN_LINES } from "@/shared/lib/library/drawn-part";
import { useSourceFailureReason } from "@/shared/lib/library/use-source-failure-reason";
import { Button } from "@/shared/ui";

import { useSourceText } from "../../lib/sources/use-source-text";
import { lineCount, sourceLines } from "../../model/sources/source-lines";
import type { AddedSource } from "../../model/sources/use-just-added";
import { JustAddedBand } from "./JustAddedBand";
import { MissingCitation } from "./MissingCitation";
import { SourcePages, type SourceWriting } from "./SourcePages";
import { SourceText } from "./SourceText";

/**
 * A source as a person reads it: its name and facts, the pages written from it, then the file's own
 * words. The file is read because the person opened it, and nothing of it is kept.
 */
export function SourceReader({ row, anchor, rootPath, asked, writeUps, writing, added, earlierSources, onReveal, revealLabel, onOpenSource, onOpenWiki, locale, t }: {
  row: LibrarySourceRow;
  /** The place a pressed citation named. */
  anchor: string | null;
  rootPath: string | null;
  asked: LibraryUiModel["asked"];
  /** Pages citing this file, and whether each still matches its bytes. */
  writeUps: readonly LibraryWriteUpLink[];
  writing: SourceWriting;
  /** What the last Add brought in, while this is the first of it. */
  added: {
    files: readonly AddedSource[];
    /** Those a page can be written from; the press names the first of them. */
    waiting: readonly LibrarySourceRow[];
    writing: SourceWriting;
    undo: TakeBackImport | null;
  } | null;
  /** Every source's path, to know whether the earlier file of a renamed one is still here. */
  earlierSources: ReadonlySet<string>;
  onReveal: () => void;
  revealLabel: string;
  onOpenSource: (path: string) => void;
  onOpenWiki: (slug: string) => void;
  locale: string;
  t: ReturnType<typeof useTranslations<"library">>;
}) {
  const state = useSourceText({ path: row.path, rootPath, mtime: row.mtime });
  const lines = useMemo(() => sourceLines(state.text?.units ?? []), [state.text]);
  const question = useMemo(() => ({ asks: "cited-places" as const, source: row.path }), [row.path]);
  const { held } = useLibraryAnswer(asked, question);
  const places = held?.question.source === row.path ? held.reply.places : NO_PLACES;

  const failureReason = useSourceFailureReason();
  const failure = state.phase === "failed" ? parseNativeError(state.error).code : null;
  const isDamaged = failure === "source-damaged" || failure === "source-damaged-pdf";
  const isEmpty = row.isBlank === true || (state.text !== null && lines.length === 0 && state.text.format !== "pdf" && state.text.format !== "binary" && !state.text.stopped);
  const isPartlyRead = lines.length > 0 && (state.text?.units.some(({ text }) => text.includes(NOT_READ)) ?? false);
  const isAnchorHere = anchor !== null && lines.some((line) => line.anchor === anchor);
  const count = lineCount(lines);

  return (
    <article data-testid="library-source-reader" className="mx-auto w-full max-w-180 px-10 pb-16 pt-10">
      <header className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="break-all text-display font-[var(--font-weight-signature)] tracking-[var(--tracking-card)] text-[color:var(--color-text-primary)]">
            {row.name}
          </h2>
          <p data-testid="library-source-facts" className="mt-2 flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-1 text-label leading-label text-[color:var(--color-text-tertiary)]">
            <span className="min-w-0 break-all font-mono">{row.path}</span>
            <span>{formatSourceBytes(row.bytes)}</span>
            {count > DRAWN_LINES ? <span>{t("source.lineCount", { count })}</span> : null}
          </p>
        </div>
        {rootPath ? (
          <Button size="sm" variant="outline" data-testid="library-source-open" onClick={onReveal} className="mt-0.5 flex-none">
            {revealLabel}
          </Button>
        ) : null}
      </header>

      {added ? (
        <JustAddedBand added={added.files} waiting={added.waiting.length} writing={added.writing} undo={added.undo} earlierSources={earlierSources} onOpen={onOpenSource} t={t} />
      ) : null}
      {added === null || writeUps.length > 0 ? (
        <SourcePages state={row.state} writeUps={writeUps} writing={writing} canWrite={!isDamaged && !isEmpty} onOpenWiki={onOpenWiki} t={t} />
      ) : null}

      <section aria-label={t("source.textAria")} data-testid="library-source-text" data-state={state.phase} className="mt-6 border-t border-[color:var(--color-divider)] pt-5">
        {anchor !== null && state.phase !== "reading" && !isAnchorHere && !isDamaged ? (
          <MissingCitation path={row.path} anchor={anchor} rootPath={rootPath} mtime={row.mtime} t={t} />
        ) : null}
        {state.phase === "reading" ? (
          <p className="motion-swap-in text-body leading-body text-[color:var(--color-text-tertiary)]">{t("source.reading")}</p>
        ) : null}
        {isDamaged ? (
          <Unreadable
            what={failure === "source-damaged-pdf" ? failureReason(state.error)! : t("source.damaged")}
            next={t("source.damagedNext")}
          />
        ) : state.phase === "failed" ? (
          <Unreadable what={t("source.unreadable")} next={failureReason(state.error) ?? t("source.unreadableNext")} />
        ) : null}
        {state.text && lines.length === 0 ? (
          <Unreadable what={isEmpty ? t("source.empty") : t("source.noReader", { fileManager: writing.fileManager })} next={null} />
        ) : null}
        {isPartlyRead ? (
          <p role="note" data-testid="library-source-not-utf8" className="mb-4 text-body leading-body text-[color:var(--color-text-secondary)] [word-break:keep-all]">{t("source.notUtf8")}</p>
        ) : null}
        {lines.length > 0 ? (
          <SourceText key={row.path} lines={lines} count={count} anchor={isAnchorHere ? anchor : null} places={places} onOpenWiki={onOpenWiki} locale={locale} t={t} />
        ) : null}
        {state.text?.stopped ? (
          <p data-testid="library-source-stopped" className="mt-4 text-body leading-body text-[color:var(--color-text-tertiary)]">{t("source.stopped")}</p>
        ) : null}
      </section>
    </article>
  );
}

/** What the reader puts for bytes that are no UTF-8 text. */
const NOT_READ = "\uFFFD";

const NO_PLACES: never[] = [];

/** What is known of a file whose words are not shown, then what a person can do about it. */
function Unreadable({ what, next }: { what: string; next: string | null }) {
  return (
    <div data-testid="library-source-unreadable" className="flex flex-col gap-1.5 [word-break:keep-all]">
      <p className="text-body-lg leading-body-lg text-[color:var(--color-text-primary)]">{what}</p>
      {next ? <p className="text-body leading-body text-[color:var(--color-text-tertiary)]">{next}</p> : null}
    </div>
  );
}
