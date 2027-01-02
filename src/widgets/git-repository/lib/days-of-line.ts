import { calendarDaysBetween } from "@/shared/lib/locale-text/calendar-days";

/**
 * Goes down a list of commits and says where a day is named: today has no name at the top, each older day has one
 * over its first commit, and after a row that shows a date the next commit that shows a time has its day's name again.
 */
export function daysOfLine(now: Date) {
  let day = now.getTime();
  let isBroken = false;
  const isOff = (isoTime: string): boolean => calendarDaysBetween(Date.parse(isoTime), day) !== 0;
  return {
    /** Whether the day of this commit of the line is named over it. */
    begins(isoTime: string): boolean {
      const at = Date.parse(isoTime);
      const older = calendarDaysBetween(at, day);
      if (older < 0 || (older === 0 && !isBroken)) return false;
      day = at;
      isBroken = false;
      return true;
    },
    /** Whether a commit beside the line shows its date, which ends the day over it. */
    beside(isoTime: string): boolean {
      isBroken ||= isOff(isoTime);
      return isBroken;
    },
    /** Whether a commit of the line is of another day than the one named over it, and so has to say its own. */
    isOff,
    /** Another line begins, and nothing over it says which day it is. */
    beginsLine(): void {
      isBroken ||= calendarDaysBetween(day, now.getTime()) !== 0;
      day = now.getTime();
    },
    /** What stands over the commits says today by itself. */
    saysToday(): void {
      day = now.getTime();
      isBroken = false;
    },
  };
}
