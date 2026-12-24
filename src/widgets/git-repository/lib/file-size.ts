import { formatSize } from "@/shared/lib/format-size";

const BYTES_PER_KILOBYTE = 1_000;
const BYTES_PER_MEGABYTE = 1_000_000;

/** A file's size in the reader's words: whole kilobytes, one at least, and `formatSize` from a megabyte. */
export function fileSize(bytes: number, locale: string): string {
  if (bytes >= BYTES_PER_MEGABYTE) return formatSize(bytes, locale);
  return new Intl.NumberFormat(locale, { style: "unit", unit: "kilobyte", maximumFractionDigits: 0 }).format(
    Math.max(1, bytes / BYTES_PER_KILOBYTE),
  );
}
