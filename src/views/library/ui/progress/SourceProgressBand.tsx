import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { useTranslations } from "use-intl";

import { usePrefersReducedMotion } from "@/shared/lib/render-timing/use-prefers-reduced-motion";
import { cn } from "@/shared/lib/cn";
import { useTimeout } from "@/shared/lib/scheduling/use-timeout";
import type { SourceProgress } from "@/shared/lib/open-vault/library-protocol";
import { SOURCE_STATE_ORDER } from "@/widgets/library-sources-overview";

import { showsProgressChart } from "../../model/progress/source-progress-shapes";
import type { ContinueBatch, ContinueBlocked } from "../../model/sources/continue-batch";
import type { SourceStateFilter } from "../../model/sources/use-source-filter";
import { ProgressAction } from "./ProgressAction";
import { SourceProgressChart } from "./SourceProgressChart";
import { SourceStateLegend } from "./SourceStateLegend";
import { progressSentence } from "./progress-sentence";

/** Folders whose chart already drew itself in this session; a later visit draws it at once. */
const counted = new Set<string>();
/** The longest a first open waits for hashing before it draws anyway. */
const INTRO_WAIT_MS = 1200;

/**
 * How many of the folder's sources have a wiki page, and the press that writes the next ones: one row,
 * one height from `md`, so the pane under it never moves; a press refused at length makes it as tall as
 * the reason. On a folder's first visit in a session the chart draws itself in.
 */
export function SourceProgressBand({
  progress,
  vaultScope,
  batch,
  blocked,
  filter,
  workLine,
  agentName,
  locale,
  t,
}: {
  /** Where the sources stand and how the pages grew, as Rust counts them for the reader's day. */
  progress: SourceProgress;
  vaultScope: string;
  batch: ContinueBatch;
  /** Null when Continue can run. */
  blocked: ContinueBlocked | null;
  filter: SourceStateFilter;
  /**
   * The agent's work line, in the app only. Its slot is part of the cell from the first paint, so the
   * first event moves nothing; null on the web, where no agent works.
   */
  workLine: ReactNode | null;
  /** The connected agent's name, said beside the write button; null names no agent in particular. */
  agentName: string | null;
  locale: string;
  t: ReturnType<typeof useTranslations<"library">>;
}) {
  const reduced = usePrefersReducedMotion();
  const [intro] = useState(() => !counted.has(vaultScope) && !reduced);
  useEffect(() => {
    counted.add(vaultScope);
  }, [vaultScope]);
  // A first open says a settled count: it waits while cited files are still being checked, for at most `INTRO_WAIT_MS`.
  const [waited, setWaited] = useState(!intro);
  useTimeout(() => setWaited(true), waited ? null : { after: INTRO_WAIT_MS });

  const { total, compiled, blank, byState, today } = progress;
  const complete = total > 0 && compiled === total;

  // The sources with a current page. Every other state is a press under it.
  const sentenceKind = progressSentence({ compiled, checking: byState.checking, stale: byState.stale, partial: byState.partial });
  const sentence = sentenceKind === "covered"
    ? byState.stale > 0 ? t("progress.coveredBehind", { compiled, total, behind: byState.stale }) : t("stage.read.coveredLine", { compiled, total })
    : t(`progress.${sentenceKind}`);
  const isHeld = !waited && byState.checking > 0;

  const showChart = showsProgressChart(progress.series);
  const allWritten = total > 0 && compiled + blank === total;
  const saysWhyNot = blocked !== null && !allWritten && batch.next.length > 0;
  const grouped = useMemo(() => new Intl.NumberFormat(locale), [locale]);
  const presses = SOURCE_STATE_ORDER.filter((state) => byState[state] > 0);
  const compactPresses = presses.length > 2;
  /* With one state the sentence already says it, so no legend is drawn. */
  const legendShown = presses.length > 1;
  const { state: filterState, clear: clearFilter } = filter;
  useEffect(() => {
    if (!legendShown && filterState !== null) clearFilter();
  }, [clearFilter, filterState, legendShown]);

  return (
    <section
      aria-label={t("progress.aria")}
      data-testid="library-progress"
      className="@container flex-none"
    >
      {/*
       * The overview's own inset, gap and panel width, so each cell heads the column under it. From
       * 60rem the cells share two rows: the number, the chart and the press on the first, the
       * legend, the chart's line and the work line on the second.
       */}
      <div
        className={cn(
          "relative flex items-start gap-x-7 gap-y-3 px-10 after:absolute after:inset-x-10 after:bottom-0 after:h-px after:bg-[color:var(--color-border-soft)] @max-[40rem]:after:inset-x-5 py-5 @max-[40rem]:px-5 @min-[60rem]:py-5.5",
          saysWhyNot ? "@max-[60rem]:min-h-[136px] @min-[60rem]:min-h-[124px]" : "@max-[60rem]:h-[136px] @min-[60rem]:h-[124px]",
        )}
      >
        <div className="flex min-w-0 flex-1 items-start gap-x-8">
          <div
            data-testid="library-progress-statement"
            className={cn(
              "flex min-w-0 max-w-[35rem] flex-1 flex-col",
              showChart && "@min-[60rem]:w-[26rem] @min-[60rem]:flex-none",
            )}
          >
            <p
              data-testid="library-progress-sentence"
              className="min-w-0 text-pretty break-keep text-title leading-title font-[var(--font-weight-strong)] tabular-nums text-[color:var(--color-text-primary)] transition-opacity duration-[var(--motion-fast)] ease-[var(--motion-ease)]"
              style={isHeld ? { opacity: 0 } : undefined}
            >
              {sentence}
              {today > 0 ? (
                <span data-testid="library-progress-today" className="ml-2.5 inline-block motion-swap-in whitespace-nowrap text-label font-normal text-[color:var(--color-indigo-accent)]">
                  {t("progress.today", { count: today })}
                </span>
              ) : null}
            </p>

            <div className="mt-2.5 flex min-w-0 flex-col">
              {/* One press per state the folder holds; each narrows the list and lights its marks. */}
              {legendShown ? (
                <SourceStateLegend
                  presses={presses}
                  byState={byState}
                  total={total}
                  complete={complete}
                  compact={compactPresses}
                  filter={filter}
                  grouped={grouped}
                  t={t}
                />
              ) : (
                /* The legend's row is kept empty, so the statement stands at one height across folders. */
                <div aria-hidden data-testid="library-source-states-reserve" className="h-6" />
              )}
            </div>
          </div>

          {showChart ? (
            /* Change over time, the one thing the count cannot say; it steps aside when too narrow to read. */
            <div className="@container hidden min-w-0 max-w-[26rem] flex-1 @min-[60rem]:block">
              <div className="@max-[9rem]:hidden">
                <SourceProgressChart progress={progress} intro={intro} started={!isHeld} reduced={reduced} locale={locale} t={t} />
              </div>
            </div>
          ) : null}
        </div>

        <ProgressAction
          complete={allWritten}
          blocked={blocked}
          batch={batch}
          agentName={agentName}
          workLine={workLine}
          t={t}
        />
      </div>
    </section>
  );
}
