import { useEffect, useMemo, useRef, useState } from "react";
import type { useTranslations } from "use-intl";

import type { CitedPlace } from "@/shared/lib/open-vault/library-protocol";
import { cn } from "@/shared/lib/cn";
import { drawnPart, pieceText } from "@/shared/lib/library/drawn-part";
import { Button } from "@/shared/ui";
import { controlClass } from "@/shared/ui/control-class";

import { citingPages, type SourceLine } from "../../model/sources/source-lines";

/**
 * The file's own words, verbatim, with each line's address in the left margin. A line a wiki page
 * cites stands on its own ground with that page's name at its end. Text is drawn as text: a file of
 * HTML is read, never rendered. A long file is drawn a part at a time and says so.
 */
export function SourceText({ lines, count, anchor, places, onOpenWiki, locale, t }: {
  lines: readonly SourceLine[];
  /** How many lines the file has. */
  count: number;
  /** The place a pressed citation named, which is one of the lines. */
  anchor: string | null;
  places: readonly CitedPlace[];
  onOpenWiki: (slug: string) => void;
  locale: string;
  t: ReturnType<typeof useTranslations<"library">>;
}) {
  const [asked, setAsked] = useState({ anchor, times: 1, isFromStart: false });
  if (asked.anchor !== anchor) setAsked({ anchor, times: 1, isFromStart: false });
  const texts = useMemo(() => lines.map((line) => line.text), [lines]);
  const pages = useMemo(() => citingPages(places), [places]);
  const part = useMemo(() => {
    const at = anchor === null || asked.isFromStart ? -1 : lines.findIndex((line) => line.anchor === anchor);
    return drawnPart(texts, at < 0 ? null : { index: at, at: 0 }, asked.times);
  }, [anchor, asked.isFromStart, asked.times, lines, texts]);

  const citedRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (anchor === null) return;
    // Optional call: jsdom has no scroller, and a landing is not worth throwing over.
    citedRef.current?.scrollIntoView?.({ behavior: "auto", block: "center" });
    citedRef.current?.focus({ preventScroll: true });
  }, [anchor]);

  const first = part.pieces[0];
  const last = part.pieces.at(-1);
  const startsLater = first !== undefined && (first.index > 0 || first.from > 0);
  const endsEarly = last !== undefined && (last.index < lines.length - 1 || last.to < texts[last.index]!.length);
  /** A line that does not fit is told in characters: its line count would say that nothing is missing. */
  const isInCharacters = last !== undefined && (last.to < texts[last.index]!.length || (first?.from ?? 0) > 0);
  const number = (value: number) => value.toLocaleString(locale);

  return (
    <>
      <div data-testid="library-source-lines" className="flex flex-col text-reading leading-prose text-[color:var(--color-text-secondary)]">
        {part.pieces.map((piece, order) => {
          const line = lines[piece.index]!;
          const citing = line.anchor === null ? undefined : pages.get(line.anchor);
          const before = order > 0 ? lines[part.pieces[order - 1]!.index] : undefined;
          const isRunStart = before?.anchor !== line.anchor;
          const isArrival = anchor !== null && line.anchor === anchor;
          return (
            <div key={piece.index}>
              {line.sheet !== undefined ? (
                <h3 className="pb-1 pt-4 text-label font-[var(--font-weight-emphasis)] leading-label text-[color:var(--color-text-tertiary)]">{line.sheet}</h3>
              ) : null}
              <div
                ref={isArrival && isRunStart ? citedRef : undefined}
                tabIndex={isArrival && isRunStart ? -1 : undefined}
                data-testid={isArrival ? "library-source-arrival" : citing ? "library-source-cited" : undefined}
                data-anchor={line.anchor ?? undefined}
                className={cn(
                  // The margin column hangs left of the text, so the words stand on the title's edge.
                  "-ml-14 -mr-2.5 grid grid-cols-[44px_minmax(0,1fr)_auto] gap-x-3 rounded-chip pr-2.5 focus:outline-none",
                  isArrival ? "bg-[color:var(--color-overlay-3)]" : citing ? "bg-[color:var(--color-overlay-2)]" : null,
                )}
              >
                {/* The address sits in a line of the text's own size, so the two share a baseline. */}
                <span aria-hidden className="select-none text-right">
                  <span className="font-mono text-label text-[color:var(--color-text-quaternary)]">{piece.from === 0 ? line.address : ""}</span>
                </span>
                {/* The minimum is one line, so a blank line keeps its height. */}
                <span className="min-h-[1lh] min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{pieceText(line.text, piece)}</span>
                {citing && isRunStart ? (
                  <button
                    type="button"
                    data-testid="library-source-cited-by"
                    title={t("source.citedBy", { pages: citing.map((page) => page.title).join(", ") })}
                    onClick={() => onOpenWiki(citing[0]!.slug)}
                    className={controlClass({ shape: "link", tone: "default", hoverInk: "strong", className: "max-w-40 self-start text-label" })}
                  >
                    <span className="min-w-0 truncate">
                      {citing.length > 1 ? t("source.citedByMore", { page: citing[0]!.title, count: citing.length - 1 }) : citing[0]!.title}
                    </span>
                  </button>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
      {startsLater || endsEarly ? (
        <div data-testid="library-source-part" className="mt-5 flex flex-wrap items-center gap-3 text-body leading-body text-[color:var(--color-text-tertiary)]">
          <p>
            {isInCharacters
              ? t("source.partCharacters", { shown: number(part.shown), total: number(part.total) })
              : startsLater
                ? t("source.partFrom", { from: number(Number(lines[first.index]!.address) || first.index + 1), shown: number(part.pieces.length), total: number(count) })
                : t("source.partLines", { shown: number(Number(lines[last!.index]!.address) || part.pieces.length), total: number(count) })}
          </p>
          {startsLater ? (
            <Button size="sm" variant="outline" className="h-7 px-3" data-testid="library-source-from-start" onClick={() => setAsked({ anchor, times: 1, isFromStart: true })}>
              {t("source.fromStart")}
            </Button>
          ) : null}
          {endsEarly ? (
            <Button size="sm" variant="outline" className="h-7 px-3" data-testid="library-source-more" onClick={() => setAsked((now) => ({ ...now, times: now.times + 1 }))}>
              {t("source.more")}
            </Button>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
