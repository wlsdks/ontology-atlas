import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { useTranslations } from "use-intl";

import { usePrefersReducedMotion } from "@/shared/lib/render-timing/use-prefers-reduced-motion";
import { cn } from "@/shared/lib/cn";
import { useTimeout } from "@/shared/lib/scheduling/use-timeout";
import type { SourceProgress } from "@/shared/lib/open-vault/library-protocol";
import {
  formatSourceShare,
  segmentClip,
  SOURCE_STATE_ORDER,
  sourceShare,
  sourceStateFill,
} from "@/widgets/library-sources-overview";

import { nextBatchEnd, showsProgressChart, stateBoundaries } from "../../model/progress/source-progress-shapes";
import type { ContinueBatch, ContinueBlocked } from "../../model/sources/continue-batch";
import type { SourceStateFilter } from "../../model/sources/use-source-filter";
import { ProgressAction } from "./ProgressAction";
import { SourceProgressChart } from "./SourceProgressChart";
import { SourceStateLegend } from "./SourceStateLegend";
import { useBandMotion } from "./use-band-motion";
import { progressSentence } from "./progress-sentence";

/** Folders whose band already grew their bar this session; a later visit draws the values at once. */
const counted = new Set<string>();
/** The longest a first open waits for hashing before it draws anyway. */
const INTRO_WAIT_MS = 1200;
/** Folders whose bar already carried the light at 100% this session. */
const lit = new Set<string>();

/**
 * How far the folder's sources are into wiki pages, and the press that writes the next ones: one row,
 * one height from `md` while its press runs, so the pane under it never moves; a press refused at length
 * makes it as tall as the reason. On a folder's first visit in a session the
 * bar and the chart grow; the figures stand at their value from the first frame, so none disagrees
 * with another.
 */
export function SourceProgressBand({
  progress,
  changedSince,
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
  /** Of the sources with a page, those that changed after a page of theirs was written, so it is to write again. */
  changedSince: number;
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
  // A first open draws settled numbers: it waits while cited files are still being checked,
  // for at most `INTRO_WAIT_MS`, so the bar does not start for one number and swerve to another.
  const [waited, setWaited] = useState(!intro);
  useTimeout(() => setWaited(true), waited ? null : { after: INTRO_WAIT_MS });

  const { total, compiled, blank, byState, percent, today } = progress;
  const complete = total > 0 && compiled === total;
  const boundaries = stateBoundaries(byState, total);

  const segmentRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const [lightOn, setLightOn] = useState(false);
  // On the one share rule every Sources bar uses.
  const shareText = formatSourceShare(sourceShare(compiled, total), t);

  // The sources with a current page. Every other state is a press under the bar.
  const sentenceKind = progressSentence({ compiled, checking: byState.checking, stale: byState.stale, partial: byState.partial });
  const sentence = sentenceKind === "covered"
    ? changedSince > 0 ? t("progress.coveredBehind", { compiled, total, behind: changedSince }) : t("stage.read.coveredLine", { compiled, total })
    : t(`progress.${sentenceKind}`);

  const hold = !waited && byState.checking > 0;
  const [started, setStarted] = useState(!intro);
  const start = useCallback(() => setStarted(true), []);
  useBandMotion(boundaries, { intro, reduced, hold, onStart: start }, (drawn, settled) => {
    // Each segment is a full-width layer clipped to its share, so read in part keeps its hatching.
    let start = 0;
    SOURCE_STATE_ORDER.forEach((_, i) => {
      const end = drawn[i] ?? 0;
      const segment = segmentRefs.current[i];
      if (segment) segment.style.clipPath = segmentClip(start, end);
      start = end;
    });
    if (settled && complete && !reduced && !lit.has(vaultScope)) {
      lit.add(vaultScope);
      setLightOn(true);
    }
  });

  const showChart = showsProgressChart(progress.series);
  const running = batch.running.size > 0;
  const allWritten = total > 0 && compiled + blank === total;
  const saysWhyNot = blocked !== null && !allWritten && (batch.next.length > 0 || running);
  // Pointing at Continue, or focusing it, shows on the bar how far its sources would take the first segment.
  const [aimed, setAimed] = useState(false);
  const nextShown = aimed && blocked === null && !running && batch.next.length > 0;
  const pageEnd = boundaries[0] ?? 0;
  const nextEnd = nextBatchEnd(pageEnd, batch.next.length, total);
  const grouped = useMemo(() => new Intl.NumberFormat(locale), [locale]);
  const presses = SOURCE_STATE_ORDER.filter((state) => byState[state] > 0);
  const compactPresses = presses.length > 2;
  /* With one state the number, the sentence and the bar already say it, so no legend is drawn. */
  const legendShown = presses.length > 1;
  const { state: filterState, clear: clearFilter } = filter;
  useEffect(() => {
    if (!legendShown && filterState !== null) clearFilter();
  }, [clearFilter, filterState, legendShown]);

  return (
    <section
      aria-label={t("progress.aria")}
      data-testid="library-progress"
      data-percent={percent}
      data-complete={complete ? "" : undefined}
      className="@container flex-none"
    >
      {/*
       * The overview's own inset, gap and panel width, so each cell heads the column under it. From
       * 60rem the cells share two rows: the number, the chart and the press on the first, the
       * legend, the chart's line and the work line on the second.
       */}
      <div
        className={cn(
          "flex items-start gap-x-7 gap-y-3 border-b border-[color:var(--color-border-soft)] px-10 py-5 @max-[40rem]:px-5 @min-[60rem]:py-5.5",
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
            {/* One line from 60rem: the number, what it counts, then today's change. Narrower, the sentence takes its own line. */}
            <div
              data-testid="library-progress-number-cell"
              className="flex min-w-0 items-center transition-opacity duration-[var(--motion-fast)] ease-[var(--motion-ease)] @min-[60rem]:min-h-10"
              style={started ? undefined : { opacity: 0 }}
            >
            <div className="grid min-w-0 flex-1 grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-2.5 gap-y-0.5 @min-[60rem]:flex @min-[60rem]:gap-x-3">
              <span
                data-testid="library-progress-percent"
                className="text-display leading-display-tight font-[var(--font-weight-strong)] tabular-nums whitespace-nowrap text-[color:var(--color-text-primary)]"
              >
                {shareText}
              </span>
              {today > 0 ? (
                <span
                  data-testid="library-progress-today"
                  className="motion-swap-in whitespace-nowrap text-label leading-body tabular-nums text-[color:var(--color-indigo-accent)] @min-[60rem]:order-last @min-[60rem]:flex-none"
                >
                  {t("progress.today", { count: today })}
                </span>
              ) : null}
              <p
                data-testid="library-progress-sentence"
                className="col-span-2 min-w-0 text-pretty text-body-lg leading-body-lg text-[color:var(--color-text-primary)]"
              >
                {sentence}
              </p>
            </div>
            </div>

            <div data-testid="library-progress-bar-cell" className="mt-2.5 flex min-w-0 flex-col gap-1 @min-[60rem]:mt-1.5">
              <span
                aria-hidden
                data-testid="library-progress-bar"
                className="relative block h-1.5 w-full overflow-hidden rounded-full"
              >
                {SOURCE_STATE_ORDER.map((state, i) => (
                  <span
                    key={state}
                    ref={(node) => {
                      segmentRefs.current[i] = node;
                    }}
                    data-state={state}
                    className="motion-progress-segment absolute inset-0"
                    style={{ background: sourceStateFill(state, complete), clipPath: segmentClip(0, 0) }}
                  />
                ))}
                <span
                  data-testid="library-progress-next"
                  data-shown={nextShown ? "" : undefined}
                  className={cn(
                    "absolute inset-0 bg-[color:var(--color-source-page)] transition-opacity duration-[var(--motion-fast)] ease-[var(--motion-ease)]",
                    nextShown ? "opacity-50" : "opacity-0",
                  )}
                  style={{ clipPath: segmentClip(pageEnd, nextEnd) }}
                />
                {lightOn ? (
                  <span
                    data-testid="library-progress-light"
                    onAnimationEnd={() => setLightOn(false)}
                    className="motion-progress-light absolute inset-y-0 left-0 w-1/3 bg-[image:linear-gradient(90deg,transparent,var(--color-success-text-a90)_50%,transparent)]"
                  />
                ) : null}
              </span>
              {/* One press per state the folder holds, in the bar's order; each narrows the list and lights its marks. */}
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
            /* Change over time, the one thing the number cannot say; it steps aside when too narrow to read. */
            <div className="@container hidden min-w-0 max-w-[26rem] flex-1 @min-[60rem]:block">
              <div className="@max-[9rem]:hidden">
                <SourceProgressChart progress={progress} intro={intro} started={started} reduced={reduced} locale={locale} t={t} />
              </div>
            </div>
          ) : null}
        </div>

        <ProgressAction
          complete={allWritten}
          blocked={blocked}
          batch={batch}
          running={running}
          agentName={agentName}
          workLine={workLine}
          onAimChange={setAimed}
          t={t}
        />
      </div>
    </section>
  );
}
