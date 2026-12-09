/**
 * The header's short update date: Korean as `MM.DD`, other locales by `Intl` ("Dec 9" in English),
 * with the year only when it is not this year's.
 */
export function formatUpdatedDate(input: Date | string | null | undefined, locale: string, now: Date): string {
  if (input === null || input === undefined) return "";
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) return "";
  const thisYear = date.getFullYear() === now.getFullYear();
  if (locale === "ko") {
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return thisYear ? `${month}.${day}` : `${date.getFullYear()}.${month}.${day}`;
  }
  return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", ...(thisYear ? {} : { year: "numeric" }) }).format(date);
}
