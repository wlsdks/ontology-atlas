/** When a document says that a person reviewed it. */
export interface ReviewTime {
  /** `YYYY-MM-DD`: the day as written, or the reader's own day of a written moment. */
  day: string;
  /** The moment in epoch ms; null where only the day is written. */
  at: number | null;
}

const WRITTEN = /^(\d{4}-\d{2}-\d{2})(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?)?$/;

const localDay = (at: Date) => at.toLocaleDateString('sv-SE');

/** What `reviewed_at` says; null for anything that is no day and no time of one. */
export function readReviewTime(value: unknown): ReviewTime | null {
  const [, day, time] = typeof value === 'string' ? (WRITTEN.exec(value) ?? []) : [];
  // An engine may roll February 31 over into March, so the day has to read back as written.
  const midnight = day ? Date.parse(`${day}T00:00:00Z`) : Number.NaN;
  if (!day || Number.isNaN(midnight) || new Date(midnight).toISOString().slice(0, 10) !== day) return null;
  if (!time) return { day, at: null };
  const at = Date.parse(value as string);
  return Number.isNaN(at) ? null : { day: localDay(new Date(at)), at };
}

/** `at` as `reviewed_at` is written: the reader's own clock with its offset, to the second. */
export function reviewMoment(at: Date): string {
  const offset = -at.getTimezoneOffset();
  const two = (part: number) => String(Math.trunc(part)).padStart(2, '0');
  const wall = new Date(at.getTime() + offset * 60_000).toISOString().slice(0, 19);
  return `${wall}${offset < 0 ? '-' : '+'}${two(Math.abs(offset) / 60)}:${two(Math.abs(offset) % 60)}`;
}
