import { calendarDaysBetween } from "@/shared/lib/locale-text/calendar-days";

/** Goes down a line of commits, where today has no name and each older day is named once, over its first commit. */
export function daysOfLine(now: Date) {
  let day = now.getTime();
  return {
    /** Whether an older day than the one before begins with this commit of the line. */
    begins(isoTime: string): boolean {
      const at = Date.parse(isoTime);
      if (calendarDaysBetween(at, day) <= 0) return false;
      day = at;
      return true;
    },
    /** Whether a commit is of another day than the one named over it, and so has to say its own. */
    isOff: (isoTime: string): boolean => calendarDaysBetween(Date.parse(isoTime), day) !== 0,
  };
}
