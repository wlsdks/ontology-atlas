import type { TalkGroup, TalkRow } from './talk-rows';

type RowOf<Kind extends TalkRow['kind']> = Extract<TalkRow, { kind: Kind }>;
export type SaidRow = RowOf<'words'> | RowOf<'gap'>;

/** One turn in the order it stands on the page. */
export interface TurnParts {
  /** What the person said, all of it. */
  requests: readonly RowOf<'person'>[];
  /** What was said and done on the way, in its order, behind the line of work. */
  way: readonly TalkRow[];
  /** Parts nobody heard before the last words. */
  gapsBefore: readonly RowOf<'gap'>[];
  /** The newest message, whole. */
  newest: readonly SaidRow[];
  gapsAfter: readonly RowOf<'gap'>[];
}

/** A message stands as words, or at the head of the steps that came after it. */
const messageOf = (row: TalkRow): string | null => (row.kind === 'words' ? row.line : row.kind === 'steps' && row.said !== null ? row.id : null);

export function partsOfTurn({ rows }: Pick<TalkGroup, 'rows'>): TurnParts {
  const at = rows.findLastIndex((row) => messageOf(row) !== null);
  const last = rows[at];
  const message = last ? messageOf(last) : null;
  const requests: RowOf<'person'>[] = [];
  const [gapsBefore, gapsAfter]: [RowOf<'gap'>[], RowOf<'gap'>[]] = [[], []];
  const newest: SaidRow[] = [];
  const way: TalkRow[] = [];
  rows.forEach((row, place) => {
    if (row.kind === 'person' && !row.isReason) requests.push(row);
    else if (row.kind === 'words' && row.line === message) newest.push(row);
    else if (row.kind === 'gap') (row.line === message ? newest : place < at ? gapsBefore : gapsAfter).push(row);
    else if (row === last && row.kind === 'steps') {
      // The message stands whole below, so its steps say for themselves what they were.
      newest.push({ kind: 'words', id: row.id, line: row.id, text: row.said! });
      if (row.steps.length > 0) way.push({ ...row, said: null });
    } else way.push(row);
  });
  return { requests, way, gapsBefore, newest, gapsAfter };
}
