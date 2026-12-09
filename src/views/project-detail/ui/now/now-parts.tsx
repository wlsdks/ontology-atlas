import type { ReactNode } from "react";
import { useTranslations } from "use-intl";

export const SECTION_HEADING_CLASS =
  "text-body-lg leading-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]";

/** One row of a dot-on-axis list: the name column, then the time track. */
export const TRACK_ROW_CLASS =
  "grid h-7 min-w-0 grid-cols-[var(--namew)_minmax(0,1fr)] items-center rounded-chip transition-colors hover:bg-[color:var(--color-overlay-2)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]";

/** The time axis's two ends, starting where the tracks start. */
export const AXIS_ROW_CLASS =
  "mt-2 mb-1 flex items-center justify-between gap-3 text-caption leading-caption text-[color:var(--color-text-quaternary)]";

export function SectionHeader({
  id,
  title,
  count,
  door,
  testId,
}: {
  id: string;
  title: string;
  count: ReactNode;
  door?: ReactNode;
  testId: string;
}) {
  return (
    <div className="flex min-h-7 min-w-0 items-baseline gap-2">
      <h2 id={id} data-testid={testId} className={SECTION_HEADING_CLASS}>
        {title}
      </h2>
      <span className="font-mono text-body leading-body tabular-nums text-[color:var(--color-text-tertiary)]">{count}</span>
      <span className="flex-1" />
      {door ? <div className="shrink-0">{door}</div> : null}
    </div>
  );
}

/** A track: a hairline across the row with its marks placed on it in percent. */
export function Track({ children }: { children: ReactNode }) {
  return (
    <span aria-hidden className="relative mr-1.5 block h-7 before:absolute before:inset-x-0 before:top-1/2 before:h-px before:bg-[color:var(--color-border-soft)]">
      {children}
    </span>
  );
}

const TICK_CLASS = "absolute top-1/2 -mt-1 -ml-1 size-2 rounded-full";

/** An 8px tick at `percent` along its track. */
export function Tick({ percent, className, testId }: { percent: number; className: string; testId?: string }) {
  return <span data-testid={testId} className={`${TICK_CLASS} ${className}`} style={{ left: `${percent}%` }} />;
}

export const TICK_DOCUMENT = "border-[1.25px] border-[color:var(--color-text-tertiary)] bg-[color:var(--color-canvas)]";
export const TICK_DOCUMENT_RECENT = "bg-[color:var(--map-recent-change)]";
export const TICK_CODE = "bg-[color:var(--color-status-warning)]";
export const TICK_GONE = "border-[1.25px] border-[color:var(--color-status-warning)] bg-[color:var(--color-canvas)]";
export const TICK_RECENT = "bg-[color:var(--map-recent-change)]";

/** Whole days ago in words: today, yesterday, or n days ago. */
export function useAgeWords(): (days: number) => string {
  const t = useTranslations("projectPages.detail");
  const tAge = useTranslations("editProvenance.age");
  return (days) => (days === 0 ? t("changedToday") : days === 1 ? tAge("yesterday") : tAge("daysAgo", { count: days }));
}
