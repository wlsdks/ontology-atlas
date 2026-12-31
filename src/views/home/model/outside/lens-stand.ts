import type { PartPlace } from '@/shared/contract/tickets';
import { linesOf, type ListedLine } from '@/shared/lib/tickets/relations/listed-lines';
import type { OutsideScope } from '@/shared/lib/tickets/use-tickets-outside-scope';
import type { MapLensLine } from '@/widgets/ontology-map';
import type { LensRow, LensStand } from '@/widgets/outside-lens';

/** A row with the line the map draws for it, where it can. */
export interface PlacedRow extends LensRow {
  mapLine: MapLensLine | null;
}

export type NodeOfDocument = ReadonlyMap<string, { id: string }>;

/** The row of a line on the map as it is now: a line begins only at a concept the map has, and one that leads elsewhere ends short. */
export function placedRow(line: ListedLine, nodes: NodeOfDocument): PlacedRow {
  const idOf = (place: PartPlace) => (place.kind === 'concept' ? (nodes.get(place.concept)?.id ?? null) : null);
  const from = idOf(line.from);
  const to = idOf(line.to);
  return { line, isDrawn: from !== null, isToOnMap: to !== null, mapLine: from === null ? null : { from, to, number: line.number as MapLensLine['number'] } };
}

/** What the person chose, by key: it stands while a new answer has it. */
export interface Choice {
  chosen: string | null;
  /** The weaker line the lens was opened for, whose row stays while others are chosen. */
  weaker: string | null;
}

export const NO_CHOICE: Choice = { chosen: null, weaker: null };

export interface LinesStand {
  kind: 'lines';
  told: Extract<LensStand, { kind: 'lines' }>['told'];
  rows: readonly PlacedRow[];
  weaker: PlacedRow | null;
  chosen: PlacedRow;
}

export type OutsideStand = LinesStand | Exclude<LensStand, { kind: 'lines' }>;

/** The lines of an answer read with a map, the numbered ones placed on it. */
export interface PlacedLines {
  told: LinesStand['told'];
  rows: readonly PlacedRow[];
  /** Every line without a number, for one of them may be what the lens was opened for. */
  weaker: readonly ListedLine[];
}

/** `null` where the answer has no line, or was read without a map to draw them on. */
export function placedLines(last: OutsideScope['last'], nodes: NodeOfDocument): PlacedLines | null {
  if (last === null || isWithoutMap(last)) return null;
  const { numbered, settling, weaker, calmer } = linesOf(last.told);
  return numbered.length === 0 ? null : { told: last.told, rows: numbered.map((line) => placedRow(line, nodes)), weaker: [...settling, ...weaker, ...calmer] };
}

/** The line that is chosen: the one asked for, else the one held, else the first the map can draw. */
export function choiceOf({ rows, weaker }: PlacedLines, asked: string | null, held: Choice): Choice {
  const isWeaker = (key: string | null): key is string => key !== null && weaker.some((line) => line.key === key);
  const isThere = (key: string | null): key is string => key !== null && (rows.some(({ line }) => line.key === key) || isWeaker(key));
  const chosen = [asked, held.chosen].find(isThere) ?? (rows.find(({ isDrawn }) => isDrawn) ?? rows[0]!).line.key;
  return { chosen, weaker: isWeaker(chosen) ? chosen : isWeaker(held.weaker) ? held.weaker : null };
}

const isWithoutMap = ({ told, map, isMapUnread }: NonNullable<OutsideScope['last']>) => map === null || isMapUnread || told.map !== 'read';

/** The other things the list says, while there is no line to list. */
export function otherStand({ last, unread, progress }: Pick<OutsideScope, 'last' | 'unread' | 'progress'>, goneProject: string | null): Exclude<OutsideStand, LinesStand> {
  if (goneProject !== null) return { kind: 'folder-gone', project: goneProject };
  if (last) {
    const { kind } = last.told.standing;
    return isWithoutMap(last) && (kind === 'lines' || kind === 'no-line') ? { kind: 'map-unread', told: last.told } : { kind: 'told', told: last.told };
  }
  return unread ? { kind: 'unread', why: unread } : { kind: 'reading', progress };
}
