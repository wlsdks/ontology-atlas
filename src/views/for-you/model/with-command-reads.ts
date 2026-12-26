import type { ForYouAskRow } from './for-you-row';

/** The asks with each command's reading: allowed here only what the card can show whole. */
export function withCommandReads(rows: readonly ForYouAskRow[], whole: ReadonlyMap<string, boolean>): readonly ForYouAskRow[] {
  return rows.map((row) => {
    if (row.command === null || row.answer !== 'reading') return row;
    const read = whole.get(row.command);
    return read === undefined ? row : { ...row, answer: read ? 'here' : 'there' };
  });
}
