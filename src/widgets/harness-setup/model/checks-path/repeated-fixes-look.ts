import type { VaultDoc } from '@/entities/docs-vault';

/** The folder in the ontology folder that holds the pages of repeated fixes (`docs/contracts/repeated-fixes.md`). */
export const REPEATED_FIXES_FOLDER = 'repeated-fixes';
const OVERVIEW_SCHEMA = 'repeated-fixes-overview/v1';

const two = (value: number) => String(value).padStart(2, '0');

/** A day as the pages write it, on this computer's calendar. */
const dayOf = (date: Date) => `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;

/** A day that exists, written `YYYY-MM-DD`. */
function isDay(text: string): boolean {
  const [, year, month, day] = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text) ?? [];
  return year !== undefined && dayOf(new Date(Number(year), Number(month) - 1, Number(day))) === text;
}

/**
 * The date of the last finished look, or null before the first. The overview is found by its format,
 * not its name. A date that is no day, or lies ahead of today, is passed over: it would start the next
 * look after the fixes it should read. O(documents).
 */
export function lastLook(docs: readonly VaultDoc[], today: Date): string | null {
  const looks = docs.find((doc) => doc.frontmatter.repeated_fixes_schema === OVERVIEW_SCHEMA)?.frontmatter.looks;
  const days = (Array.isArray(looks) ? looks : []).filter((day) => isDay(day) && day <= dayOf(today)).sort();
  return days.at(-1) ?? null;
}

/** The day a look starts from: the last look's, else two months back, at that month's last day when it is shorter. */
export function lookSince(last: string | null, today: Date): string {
  if (last !== null) return last;
  const monthEnd = new Date(today.getFullYear(), today.getMonth() - 1, 0);
  return dayOf(new Date(monthEnd.getFullYear(), monthEnd.getMonth(), Math.min(today.getDate(), monthEnd.getDate())));
}
