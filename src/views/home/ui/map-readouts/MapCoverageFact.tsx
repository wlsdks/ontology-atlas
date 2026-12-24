import { useCallback, useEffect, useRef, useState } from "react";
import { useFormatter, useTranslations } from "use-intl";

import { agentProductName } from "@/entities/agent-usage";
import { useEscapeLayer } from "@/shared/lib/overlays/escape-layers";
import { useCountUp } from "@/shared/lib/render-timing/use-count-up";
import { Button, Surface } from "@/shared/ui";
import { cn } from "@/shared/lib/cn";
import { ChromeSegment } from "@/shared/ui/controls/chrome-group";
import type { MapAnalysisChipModel, MapAnalysisRow, MapAnalysisWhen } from "../../lib/map-analysis/map-analysis-chip";
import { COVERAGE_METER_STEPS, coverageMeterSteps } from "../../lib/map-analysis/coverage-fact";

export interface MapCoverageFactProps {
  model: MapAnalysisChipModel;
  /** Opens the map conversation, whose row holds the estimate and Start. */
  onMapTheRest: () => void;
}

type Translate = ReturnType<typeof useTranslations<"mapAnalysis">>;

function whenLabel(t: Translate, when: MapAnalysisWhen): string {
  if (when.kind === "today") return t("when.today");
  if (when.kind === "yesterday") return t("when.yesterday");
  return t("when.days", { days: when.days });
}

/**
 * Whether the fact has anything to say. A first map being drawn has no count yet, and the agent
 * surface already says the agent is at work, so the fact stays out rather than say it twice.
 */
export function hasCoverageFact(model: MapAnalysisChipModel): boolean {
  return model.share !== null || model.pill.kind === "noShare" || model.pill.kind === "runningNoShare";
}

/** The analysis a fact without a count names: its number, and its day once it has finished. */
function analysisLabel(t: Translate, model: MapAnalysisChipModel): string {
  if (model.pill.kind === "noShare") return t("pill.noShare", { number: model.pill.number, when: whenLabel(t, model.pill.when) });
  if (model.pill.kind === "runningNoShare") return t("fact.analysisNumber", { number: model.pill.number });
  return "";
}

/** Ten steps, filled from the start: the share at a glance, the figures beside it say it exactly. */
function CoverageMeter({ mapped, total }: { mapped: number; total: number }) {
  const filled = coverageMeterSteps(mapped, total);
  return (
    <span aria-hidden data-testid="map-coverage-meter" data-filled-steps={filled} className="inline-flex shrink-0 items-center gap-0.5">
      {Array.from({ length: COVERAGE_METER_STEPS }, (_, index) => (
        <span
          key={index}
          className={cn(
            "h-2.5 w-1",
            index < filled ? "bg-[color:var(--color-text-secondary)]" : "bg-[color:var(--color-overlay-3)]",
          )}
        />
      ))}
    </span>
  );
}

/** The fact's words and figures, for the legend and for the folder popover that carries it when the corner has no room. */
export function MapCoverageFactLine({ model, mapped }: { model: MapAnalysisChipModel; mapped?: number }) {
  const t = useTranslations("mapAnalysis");
  const format = useFormatter();
  if (!model.share) return <span className="whitespace-nowrap">{analysisLabel(t, model)}</span>;
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span>{t("fact.coverage")}</span>
      {/* As wide as the total, so a count moving up never pushes the meter along. */}
      <b
        className="inline-block text-right font-mono font-[var(--font-weight-signature)] tabular-nums text-[color:var(--color-text-primary)]"
        style={{ minWidth: `${format.number(model.share.total).length}ch` }}
      >
        {format.number(mapped ?? model.share.mapped)}
      </b>
      <span className="font-mono tabular-nums text-[color:var(--color-text-quaternary)]">/ {format.number(model.share.total)}</span>
      <CoverageMeter mapped={mapped ?? model.share.mapped} total={model.share.total} />
    </span>
  );
}

function rowChangeLabel(t: Translate, row: MapAnalysisRow): string {
  const counts = { added: row.added, changed: row.changed };
  if (row.after === null) return t("panel.rowNoShare", counts);
  if (row.before === null) return t("panel.rowFirst", { after: row.after, ...counts });
  return t("panel.rowChange", { before: row.before, after: row.after, ...counts });
}

/**
 * The map's code-coverage fact on the legend's surface: how many of the features found in the code
 * are on the map. A press opens a short panel above it (share, when it was counted, the last five
 * analyses, the next step); a second press, Escape or a press outside closes it.
 */
export function MapCoverageFact({ model, onMapTheRest }: MapCoverageFactProps) {
  const t = useTranslations("mapAnalysis");
  const tWorkCard = useTranslations("workCard.mapping");
  const tNavRail = useTranslations("navRail.usage");
  const format = useFormatter();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const drawnMapped = useCountUp(model.share?.mapped ?? 0, undefined, { animateChanges: true, intro: false });
  const summary = model.share
    ? t("fact.coverageAria", { mapped: model.share.mapped, total: model.share.total })
    : analysisLabel(t, model);

  const close = useCallback((returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) triggerRef.current?.focus();
  }, []);

  useEscapeLayer({ open, onEscape: () => close(true) });
  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (rootRef.current?.contains(event.target as Node)) return;
      close(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
    };
  }, [open, close]);

  const { share, counted, rows, earlier, record, newerLines, offMap } = model;
  return (
    <div
      ref={rootRef}
      className="relative flex min-w-0 items-center"
      data-testid="map-analysis-chip"
      data-pill={model.pill.kind}
      data-record={record}
      data-lane-popover={open ? "open" : undefined}
    >
      <ChromeSegment
        ref={triggerRef}
        onClick={() => (open ? close(false) : setOpen(true))}
        aria-expanded={open}
        aria-haspopup="true"
        aria-label={t("pill.label", { summary })}
        data-testid="map-analysis-chip-trigger"
        active={open}
        className="text-label"
      >
        <MapCoverageFactLine model={model} mapped={drawnMapped} />
      </ChromeSegment>
      <Surface
        open={open}
        origin="bottom left"
        role="group"
        aria-label={t("panel.title")}
        data-testid="map-analysis-panel"
        className="absolute bottom-[calc(100%+var(--chrome-group-inset)+9px)] left-0 z-30 w-[320px] max-w-[calc(100vw-2rem)] whitespace-normal rounded-card border border-[color:var(--topology-floating-panel-border)] bg-[color:var(--topology-floating-panel-surface)] shadow-[var(--topology-floating-panel-shadow)]"
      >
        <div className="border-b border-[color:var(--topology-floating-panel-divider)] px-3 py-2 font-mono text-caption uppercase tracking-[var(--tracking-caps-14)] text-[color:var(--color-text-quaternary)]">
          {t("panel.title")}
        </div>
        <div className="flex flex-col gap-3 px-3 py-3">
          {share ? (
            <div className="flex flex-col gap-1">
              <p className="text-body leading-body text-[color:var(--color-text-primary)]" data-testid="map-analysis-share">
                {offMap === 0
                  ? t("panel.shareAll", { total: share.total })
                  : t("panel.share", { mapped: share.mapped, total: share.total, percent: share.percent })}
              </p>
              <p className="text-label leading-label text-[color:var(--color-text-tertiary)]" data-testid="map-analysis-what-counts">
                {t("panel.whatCounts")}
              </p>
              {counted ? (
                <p className="text-label leading-label text-[color:var(--color-text-tertiary)]" data-testid="map-analysis-counted">
                  {t("panel.counted", { number: counted.number, when: whenLabel(t, counted.when) })}
                </p>
              ) : null}
            </div>
          ) : null}
          {rows.length > 0 ? (
            <section aria-label={t("panel.listTitle")} className="flex flex-col gap-1.5">
              <h3 className="font-mono text-caption uppercase tracking-[var(--tracking-caps-14)] text-[color:var(--color-text-quaternary)]">
                {t("panel.listTitle")}
              </h3>
              <ol className="flex flex-col gap-2" data-testid="map-analysis-rows">
                {rows.map((row) => {
                  const date = format.dateTime(new Date(row.at), { month: "short", day: "numeric" });
                  return (
                    <li key={row.id} className="flex flex-col gap-0.5" data-testid="map-analysis-row">
                      <span className="truncate text-body leading-body text-[color:var(--color-text-secondary)]">
                        {row.agent
                          ? t("panel.row", { number: row.number, date, agent: agentProductName(row.agent) ?? tNavRail("agentFallback") })
                          : t("panel.rowNoAgent", { number: row.number, date })}
                      </span>
                      <span className="text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">
                        {rowChangeLabel(t, row)}
                      </span>
                    </li>
                  );
                })}
              </ol>
              {earlier > 0 ? (
                <p className="text-label leading-label text-[color:var(--color-text-quaternary)]" data-testid="map-analysis-earlier">
                  {t("panel.earlier", { count: earlier })}
                </p>
              ) : null}
            </section>
          ) : null}
          {newerLines > 0 ? (
            <p className="text-label leading-label text-[color:var(--color-text-tertiary)]" data-testid="map-analysis-newer-lines">
              {t("panel.newerLines", { count: newerLines })}
            </p>
          ) : null}
          {record === "absent" ? (
            <div className="flex flex-col gap-1" data-testid="map-analysis-no-record">
              <p className="text-body leading-body text-[color:var(--color-text-secondary)]">{t("panel.noRecord")}</p>
              <p className="text-label leading-label text-[color:var(--color-text-tertiary)]">{t("panel.where")}</p>
            </div>
          ) : null}
          {record === "unreadable" ? (
            <p className="text-body leading-body text-[color:var(--color-text-secondary)]" data-testid="map-analysis-unreadable">
              {t("panel.unreadable")}
            </p>
          ) : null}
          {offMap > 0 ? (
            <div className="flex flex-col items-start gap-1.5 border-t border-[color:var(--topology-floating-panel-divider)] pt-3">
              <Button
                size="sm"
                variant="outline"
                data-testid="map-analysis-map-rest"
                onClick={() => {
                  close(false);
                  onMapTheRest();
                }}
              >
                {tWorkCard("startTitle")}
              </Button>
              <p className="text-label leading-label text-[color:var(--color-text-tertiary)]">{t("action.mapRestHelp")}</p>
            </div>
          ) : null}
        </div>
      </Surface>
    </div>
  );
}
