import type { Said } from '@/shared/contract/work-status';

/** A closing paragraph longer than this would be a second long text under the fold. */
const CLOSING_MAX_CHARS = 400;

/** The last paragraph of an answer, where an agent asks; `null` for one cut before its end, and where that end is code or a table's. */
export function closingOf({ text, isCut }: Said): string | null {
  const last = text.trimEnd().split(/\n[^\S\n]*\n/).at(-1) ?? '';
  return isCut || last.length > CLOSING_MAX_CHARS || /^\s*(?:```|~~~|\|)/m.test(last) ? null : last;
}
