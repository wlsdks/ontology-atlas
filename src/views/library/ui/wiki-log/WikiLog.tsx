import { useState } from "react";
import { useLocale, type useTranslations } from "use-intl";

import type { WikiLogEntry } from "@/features/library";
import { Button } from "@/shared/ui/controls/button";

import { localizeWikiLogSummary } from "../../lib/wiki/wiki-log-summary";
import { pagesOfLogSummary } from "../../lib/wiki/wiki-log-pages";
import { writerLabel } from "../../lib/wiki/writer-label";
import { wikiDayText } from "../../model/index-column/wiki-day-text";
import { PageDoors } from "../check-report/PageDoors";

const RUNS_AT_ONCE = 50;

/** What was done to the wiki, newest first: one line per run of `wiki/_log.md`, with the pages it left. */
export function WikiLog({
  entries,
  nowMs,
  pageTitle,
  onOpenPage,
  t,
}: {
  /** In file order, oldest first. */
  entries: readonly WikiLogEntry[];
  nowMs: number;
  /** Undefined for a page the folder no longer holds. */
  pageTitle: (slug: string) => string | undefined;
  onOpenPage: (slug: string) => void;
  t: ReturnType<typeof useTranslations<"library">>;
}) {
  const locale = useLocale();
  const [shown, setShown] = useState(RUNS_AT_ONCE);
  const runs = entries.toReversed().slice(0, shown);
  const older = entries.length - runs.length;
  const when = (at: string) => {
    const ms = Date.parse(at);
    if (Number.isNaN(ms)) return at;
    const time = new Date(ms).toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
    return [wikiDayText(ms, Math.max(nowMs, ms), locale, t), time].filter(Boolean).join(" ");
  };
  const pagesLine = (label: string, slugs: readonly string[]) => slugs.length === 0 ? null : (
    <div className="mt-1.5 flex items-baseline gap-x-3">
      <span className="flex-none text-label leading-label text-[color:var(--color-text-tertiary)]">{label}</span>
      <PageDoors
        pages={slugs.filter((slug) => pageTitle(slug) !== undefined)}
        pageTitle={pageTitle}
        suffixes={slugs.filter((slug) => pageTitle(slug) === undefined).map((slug) => t("log.gone", { name: slug.replace(/^wiki\//, "") }))}
        onOpenPage={onOpenPage}
      />
    </div>
  );
  return (
    <article data-testid="library-log" className="mx-auto w-full max-w-[var(--measure-doc-column)] px-10 pb-[var(--page-bottom-breath)] pt-8">
      <h2 className="text-display font-[var(--font-weight-signature)] leading-title tracking-[var(--tracking-card)] text-[color:var(--color-text-primary)]">
        {t("wikiIndex.views.log")}
      </h2>
      {entries.length === 0 ? (
        <p data-testid="library-log-empty" className="mt-3 text-body leading-body text-[color:var(--color-text-secondary)] [word-break:keep-all]">{t("log.empty")}</p>
      ) : (
        <ol className="mt-4 divide-y divide-[color:var(--color-divider)]">
          {runs.map((entry, index) => {
            const pages = entry.kind === "lint" ? null : pagesOfLogSummary(entry.summary);
            return (
              <li key={`${entries.length - index}`} data-testid="library-log-run" data-run-kind={entry.kind} className="py-3">
                <p className="flex flex-wrap items-baseline justify-between gap-x-4">
                  <span className="text-body leading-body text-[color:var(--color-text-primary)]">{t(`log.${entry.kind}`)}</span>
                  <span className="text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">{when(entry.at)} · {writerLabel(entry.writer, t)}</span>
                </p>
                {pages ? (
                  <>
                    {pagesLine(t("log.new"), pages.created)}
                    {pagesLine(t("log.revised"), pages.revised)}
                  </>
                ) : (
                  <p className="mt-1.5 text-label leading-label text-[color:var(--color-text-tertiary)] [word-break:keep-all]">
                    {entry.kind === "lint" ? localizeWikiLogSummary(entry.summary, t) : t("log.unchanged")}
                  </p>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {older > 0 ? (
        <Button size="sm" variant="ghost" className="mt-3" data-testid="library-log-older" onClick={() => setShown((count) => count + RUNS_AT_ONCE)}>
          {t("log.older", { count: Math.min(older, RUNS_AT_ONCE) })}
        </Button>
      ) : null}
    </article>
  );
}
