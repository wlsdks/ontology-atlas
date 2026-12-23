import type { useTranslations } from "use-intl";
import { useEffect, useRef } from "react";

import { passageLabelFor, passageLabelText } from "@/features/library";
import { cn } from "@/shared/lib/cn";
import { drawnPart, pieceText, textStart } from "@/shared/lib/library/drawn-part";
import { useSourceFailureReason } from "@/shared/lib/library/use-source-failure-reason";
import type { CitedPassageState } from "../../lib/sources/use-cited-passage";
import { citationKey } from "../../model/sources/source-summary-facts";

/** Characters of one unit beside the cited ones shown at most. */
const CONTEXT_CHARS = 2_000;
const SOURCE_PASSAGE_HEADING_ID = "library-source-passage-heading";

/**
 * One unit of the file's own text, verbatim, or its start when it is too long to draw. Context is quieter than the cited unit but not
 * `text-caption`: a hard-wrapped line ends mid-sentence, so context finishes what is being checked.
 */
function PassageLine({ text, cited }: { text: string; cited: boolean }) {
  return (
    <p
      data-testid={cited ? "library-source-passage-cited" : "library-source-passage-context"}
      className={cn(
        "whitespace-pre-wrap [overflow-wrap:break-word] [word-break:keep-all]",
        cited
          ? "text-reading leading-prose text-[color:var(--color-text-primary)]"
          : "text-body leading-body text-[color:var(--color-text-tertiary)]",
      )}
    >
      {text}
    </p>
  );
}

/**
 * The passage a citation named: the one part of the file itself, and only the part a person asked for.
 * The parent keys it by `citationKey`, so re-pressing fires `focusin`; landing waits for the read.
 */
export function SourcePassageSection({ passage, t }: {
  passage: CitedPassageState;
  t: ReturnType<typeof useTranslations<"library">>;
}) {
  const failureReason = useSourceFailureReason()(passage.error);
  const placeText = passageLabelText(passageLabelFor(passage.anchor, passage.passage?.cited ?? [], passage.path), passage.anchor, t);
  const cited = passage.passage?.cited.map((unit) => unit.text) ?? [];
  const drawn = drawnPart(cited);
  const passageSectionRef = useRef<HTMLElement | null>(null);
  const landingKey = passage.phase !== "reading" ? citationKey(passage) : null;
  useEffect(() => {
    if (!landingKey) return;
    const section = passageSectionRef.current;
    if (!section) return;
    // Optional call: jsdom has no scroller, and a landing is not worth throwing over.
    section.scrollIntoView?.({ behavior: "auto", block: "start" });
    section.focus({ preventScroll: true });
  }, [landingKey]);
  return (
    <section
      ref={passageSectionRef}
      data-testid="library-source-passage"
      data-state={passage.phase === "ready" ? (passage.passage?.state ?? "failed") : passage.phase}
      tabIndex={-1}
      aria-labelledby={SOURCE_PASSAGE_HEADING_ID}
      className="mt-5 border-t border-[color:var(--color-border-soft)] pt-4 focus:outline-none"
    >
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3
          id={SOURCE_PASSAGE_HEADING_ID}
          className="font-mono text-caption uppercase tracking-[var(--tracking-caps-14)] text-[color:var(--color-text-quaternary)]"
        >
          {t("source.passage.title")}
        </h3>
        <p
          data-testid="library-source-citation"
          className="min-w-0 font-mono text-caption text-[color:var(--color-text-tertiary)]"
        >
          #{passage.anchor}
          {passage.phase === "ready" && passage.passage?.state === "resolved"
            ? ` · ${placeText}`
            : null}
        </p>
      </div>

      {passage.phase === "reading" ? (
        <p className="mt-2 text-label leading-body text-[color:var(--color-text-quaternary)] [word-break:keep-all]">
          {t("source.passage.reading")}
        </p>
      ) : null}

      {passage.phase === "failed" ? (
        <p
          data-testid="library-source-passage-unreadable"
          className="mt-2 text-label leading-body text-[color:var(--color-text-tertiary)] [overflow-wrap:break-word] [word-break:keep-all]"
        >
          {failureReason
            ? t("source.passage.unreadable", { reason: failureReason })
            : t("source.passage.unreadableUnknown")}
        </p>
      ) : null}

      {passage.phase === "ready" && drawn.shown < drawn.total ? (
        <p
          data-testid="library-source-passage-part"
          className="mt-2 text-label leading-body text-[color:var(--color-text-tertiary)] [word-break:keep-all]"
        >
          {t("source.passage.part", { shown: drawn.shown, total: drawn.total })}
        </p>
      ) : null}

      {passage.phase === "ready" && passage.passage?.state === "resolved" ? (
        <div className="mt-2 flex flex-col gap-1.5 rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)] p-[var(--card-pad)]">
          {passage.passage.before.map((unit, index) => (
            <PassageLine key={`before-${index}-${unit.anchor}`} text={textStart(unit.text, CONTEXT_CHARS)} cited={false} />
          ))}
          {/* Every unit carrying the anchor. A `h:<slug>` address names a heading
              *and* the paragraphs under it, so the section is the unit there —
              showing only the first would offer the word "Records" as the evidence
              for what the Records section says. */}
          {drawn.pieces.map((piece) => (
            <PassageLine key={`cited-${piece.index}`} text={pieceText(cited[piece.index]!, piece)} cited />
          ))}
          {passage.passage.after.map((unit, index) => (
            <PassageLine key={`after-${index}-${unit.anchor}`} text={textStart(unit.text, CONTEXT_CHARS)} cited={false} />
          ))}
        </div>
      ) : null}

      {passage.phase === "ready" && passage.passage?.state === "unresolved" ? (
        <div className="mt-2 flex flex-col gap-1.5">
          {/*
             No passage and no nearest one: the paragraph beside a renamed heading is not the cited paragraph,
             and showing it would make a reader believe a page that lost its address.
           */}
          {/* Atlas's own answer wears neither the quote's voice (`text-reading`) nor the facts' (`text-label`).
             `[overflow-wrap:break-word]` is needed: the interpolated address may have no break opportunity. */}
          <p
            data-testid="library-source-passage-missing"
            className="text-body leading-body text-[color:var(--color-text-primary)] [overflow-wrap:break-word] [word-break:keep-all]"
          >
            {t(passage.passage.stopped ? "source.passage.missingStopped" : "source.passage.missing", { anchor: passage.anchor })}
          </p>
          {/* The one alternative Atlas is allowed to name: the extractor itself
              reported this heading occurring more than once, so the addresses its
              occurrences carry today are a measurement, not a guess. */}
          {passage.passage.candidates.length > 0 ? (
            <p
              data-testid="library-source-passage-ambiguous"
              className="text-caption leading-body text-[color:var(--color-text-quaternary)] [overflow-wrap:break-word] [word-break:keep-all]"
            >
              {t("source.passage.ambiguous", {
                candidates: passage.passage.candidates.map((one) => `#${one}`).join(", "),
              })}
            </p>
          ) : null}
        </div>
      ) : null}

      {passage.phase === "ready" && passage.passage?.state === "no-text" ? (
        <p
          data-testid="library-source-passage-no-text"
          className="mt-2 text-label leading-body text-[color:var(--color-text-tertiary)] [overflow-wrap:break-word] [word-break:keep-all]"
        >
          {t(passage.passage.format === "pdf" ? "source.passage.noText" : "source.passage.noTextOtherFormat", { label: placeText })}
        </p>
      ) : null}
    </section>
  );
}
