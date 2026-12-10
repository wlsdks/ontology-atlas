/** What the trend form draws against: the capacity as a dashed line, in the samples' unit. */
export interface HourTraceProps {
  capacity: number | null;
}

/**
 * The trend form: the last hour as one stepped path, now at the right, the capacity dashed and a
 * gap where nothing was read. It draws nothing until the page keeps an hour of samples
 * (`docs/specs/2026-12-09-workshop-tower.md`, "Five forms").
 */
export function HourTrace(_props: HourTraceProps) {
  return null;
}
