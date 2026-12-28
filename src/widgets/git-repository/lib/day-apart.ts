/** How many days on the calendar `day` lies before `now`; a clock change makes no day longer. */
export function dayApart(day: Date, now: Date): number {
  const ofCalendar = (at: Date) => Date.UTC(at.getFullYear(), at.getMonth(), at.getDate());
  return (ofCalendar(now) - ofCalendar(day)) / 86_400_000;
}
