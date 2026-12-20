/**
 * The last day of the week that starts on `weekStart` (`YYYY-MM-DD`). A week's count is its last
 * commit before the week ended, so a change "since" that week dates from this day, not its Monday.
 */
export function weekEndDay(weekStart: string): string {
  const day = new Date(`${weekStart}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + 6);
  return day.toISOString().slice(0, 10);
}
