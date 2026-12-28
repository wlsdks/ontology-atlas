import { calendarDaysBetween } from "@/shared/lib/locale-text/calendar-days";

/** The drift axis spans this many days; an older change pins to its left edge. */
export const DRIFT_WINDOW_DAYS = 14;

/** Calendar days between an ISO time and now; 0 is today, a future time counts as today, null stays null. */
export function daysAgo(iso: string | null | undefined, nowMs: number): number | null {
  if (!iso) return null;
  const days = calendarDaysBetween(Date.parse(iso), nowMs);
  return Number.isNaN(days) ? null : Math.max(0, days);
}

/** Where `ago` days sits on an axis of `windowDays` running left (oldest) to right (today), in percent. */
export function axisPercent(ago: number, windowDays: number): number {
  return 100 * (1 - Math.min(Math.max(ago, 0), windowDays) / windowDays);
}

export interface DriftMarks {
  /** Percent along the axis, or null when that side's time is unknown. */
  documentPercent: number | null;
  codePercent: number | null;
  documentAgo: number | null;
  codeAgo: number | null;
  /** The cited file is no longer at its path: its tick is drawn hollow at today. */
  gone: boolean;
  /** Older than the axis reaches: the side's tick gives way to a cap at the left edge saying its days. */
  documentBeyond: boolean;
  codeBeyond: boolean;
  /** The oldest beyond-the-axis day count the cap says, or null when both sides fit. */
  beyondDays: number | null;
}

/** The two ticks of one drift row: when the document last changed, and when its code changed after it. */
export function driftMarks(
  row: { documentChangedAt?: string | null; pathChangedAt?: string | null; pathGone?: boolean },
  nowMs: number,
  windowDays = DRIFT_WINDOW_DAYS,
): DriftMarks {
  const gone = row.pathGone === true;
  return marksFromDays({ documentAgo: daysAgo(row.documentChangedAt, nowMs), codeAgo: gone ? 0 : daysAgo(row.pathChangedAt, nowMs), gone }, windowDays);
}

/** Ticks from days already counted, as the recent lens counts them. */
export function marksFromDays(
  { documentAgo, codeAgo, gone = false }: { documentAgo: number | null; codeAgo: number | null; gone?: boolean },
  windowDays = DRIFT_WINDOW_DAYS,
): DriftMarks {
  const documentBeyond = documentAgo !== null && documentAgo > windowDays;
  const codeBeyond = codeAgo !== null && codeAgo > windowDays;
  const beyond = [documentBeyond ? documentAgo : null, codeBeyond ? codeAgo : null].filter((days): days is number => days !== null);
  return {
    documentAgo,
    codeAgo,
    documentPercent: documentAgo === null ? null : axisPercent(documentAgo, windowDays),
    codePercent: codeAgo === null ? null : axisPercent(codeAgo, windowDays),
    gone,
    documentBeyond,
    codeBeyond,
    beyondDays: beyond.length > 0 ? Math.max(...beyond) : null,
  };
}
