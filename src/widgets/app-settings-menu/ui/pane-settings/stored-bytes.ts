const BYTES_PER_KILOBYTE = 1024;

/** A stored size as Settings names it: kB under a megabyte, MB from there, one decimal under 10. */
export function formatStoredBytes(bytes: number, locale: string): string {
  const megabytes = bytes / (BYTES_PER_KILOBYTE * BYTES_PER_KILOBYTE);
  const [value, unit] = megabytes >= 1 ? [megabytes, 'megabyte'] : [bytes / BYTES_PER_KILOBYTE, 'kilobyte'];
  return new Intl.NumberFormat(locale, { style: 'unit', unit, maximumFractionDigits: value < 10 ? 1 : 0 }).format(value);
}
