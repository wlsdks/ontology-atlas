/** What a reading in progress says of the page: whether the folder held no document when it began. */
interface BegunReading {
  fromEmpty: boolean;
}

/**
 * What a folder that was read shows: its documents, or the start body with or without sources. A
 * reading that began without a document keeps the start body to its end, since a file added in the
 * middle reads the folder again and would bring a half-filled list.
 */
export function shownBody({ hasDocuments, waiting, reading }: { hasDocuments: boolean; waiting: number; reading: BegunReading | null }): 'rows' | 'sources' | 'empty' {
  if (hasDocuments && !reading?.fromEmpty) return 'rows';
  return waiting > 0 || reading ? 'sources' : 'empty';
}

/**
 * The files the start body lists: those a press sends, or sent, in their order, then the ones that
 * wait for the next time. Both keep their places when a reading begins, and a file added meanwhile
 * stands last.
 */
export function listedFiles(sent: readonly string[], waiting: readonly string[]): string[] {
  const named = new Set(sent.map(composed));
  return [...sent, ...waiting.filter((source) => !named.has(composed(source)))];
}

export const composed = (source: string) => source.normalize('NFC');
