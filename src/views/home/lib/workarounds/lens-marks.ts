import { resolveNodeAgentTarget, type KnowledgeGraphNode } from '@/entities/knowledge-graph';
import { weekEndDay, type FixRecord, type PlaceId, type WorkaroundReport, type WorkaroundWeek } from '@/shared/lib/workarounds';

/** What the flat map draws for one counted concept (`OntologyMap`'s `lensMarks`). */
export interface WorkaroundLensMark {
  conceptId: string;
  count: number;
  rank: 1 | 2 | 3 | 4 | 5 | null;
  /** The ranked places all hold one count, so the map frames them and numbers none. */
  level?: true;
  /** The count it showed before it stepped down, so the map can draw the step once. */
  stepFrom?: number;
}

/** A counted concept as the map holds it. */
export interface CountedNode {
  id: string;
  name: string;
}

/**
 * The map's concepts by their document's name in the folder, which is what the count calls them
 * (`capabilities/checkout`); the map calls the same one `capability:checkout`. O(nodes).
 */
export function nodesByDocument(nodes: readonly KnowledgeGraphNode[]): ReadonlyMap<string, CountedNode> {
  return new Map(
    nodes.flatMap((node) => {
      const { ref, documented } = resolveNodeAgentTarget(node);
      return documented && ref ? [[ref, { id: node.id, name: node.display ?? node.title }] as const] : [];
    }),
  );
}

/** Marks a tie among the ranked places, off the map or on it: equal counts have no first. */
function levelled(marks: WorkaroundLensMark[], rankedCounts: readonly number[]): WorkaroundLensMark[] {
  return new Set(rankedCounts).size > 1 ? marks : marks.map((mark) => ({ ...mark, level: true }));
}

/** `marks` under the ids the map draws. A concept the map does not hold keeps its own and marks nothing. */
export function marksOnMap(marks: WorkaroundLensMark[] | null, nodes: ReadonlyMap<string, CountedNode>): WorkaroundLensMark[] | null {
  return marks && marks.map((mark) => ({ ...mark, conceptId: nodes.get(mark.conceptId)?.id ?? mark.conceptId }));
}

/** The ranks the list and the map number. */
const RANKED = 5;
const EIGHT_WEEKS = 8;

export const conceptOf = (id: PlaceId): string | null => (id.startsWith('concept:') ? id.slice('concept:'.length) : null);
const asRank = (rank: number): WorkaroundLensMark['rank'] => (rank >= 1 && rank <= RANKED ? (rank as WorkaroundLensMark['rank']) : null);

/**
 * The marks for today's count: every counted concept, its rank among mapped and off-map places
 * together (Rust's order), null when nothing is counted so nothing dims (`empty.none`).
 */
export function marksOfReport(report: WorkaroundReport | null): WorkaroundLensMark[] | null {
  if (!report || report.status !== 'ready' || report.total === 0) return null;
  const marks = report.places.flatMap((place) =>
    place.conceptId !== null && place.count > 0 ? [{ conceptId: place.conceptId, count: place.count, rank: place.rank }] : [],
  );
  return levelled(marks, report.places.filter((place) => place.rank !== null).map((place) => place.count));
}

/**
 * The marks for one past week the strip shows: its counts ranked most first then by id, the order
 * `rowsOfWeek` gives the list, so the map and the list number the same five.
 */
export function marksOfWeek(week: WorkaroundWeek): WorkaroundLensMark[] | null {
  const ranked = (Object.entries(week.byPlace) as [PlaceId, number][])
    .filter(([, count]) => count > 0)
    .sort(([a, countA], [b, countB]) => countB - countA || (a < b ? -1 : a > b ? 1 : 0));
  if (ranked.length === 0) return null;
  const marks = ranked.flatMap(([id, count], index) => {
    const conceptId = conceptOf(id);
    return conceptId === null ? [] : [{ conceptId, count, rank: asRank(index + 1) }];
  });
  return levelled(marks, ranked.slice(0, RANKED).map(([, count]) => count));
}

/**
 * Lays the step a recount took onto the new marks: a concept whose count fell carries the count it
 * fell from, and keeps it while the count holds, so later weeks arriving do not redraw it.
 */
export function withSteps(next: WorkaroundLensMark[] | null, previous: readonly WorkaroundLensMark[] | null): WorkaroundLensMark[] | null {
  if (!next || !previous) return next;
  const before = new Map(previous.map((mark) => [mark.conceptId, mark]));
  return next.map((mark) => {
    const was = before.get(mark.conceptId);
    if (!was) return mark;
    if (was.count > mark.count) return { ...mark, stepFrom: was.count };
    if (was.count === mark.count && was.stepFrom !== undefined) return { ...mark, stepFrom: was.stepFrom };
    return mark;
  });
}

/** The place `1`-`5` selects: today's ranked place with that rank. */
export function placeOfRank(report: WorkaroundReport | null, rank: number): PlaceId | null {
  if (!report || report.status !== 'ready') return null;
  return report.places.find((place) => place.rank === rank)?.id ?? null;
}

/** What the chip in the map's top row says, or null for no chip. */
export type WorkaroundsChip =
  | { kind: 'counting'; week: number }
  | {
      kind: 'count';
      count: number;
      /**
       * Net change since `since` (`YYYY-MM-DD`): added minus removed. The baseline is the last commit
       * before the week eight weeks back ended, so `since` is that week's Sunday, not its Monday.
       */
      change: { direction: 'up' | 'down' | 'same'; amount: number; since: string } | null;
      /** Workarounds a judged fix removed, waiting for its branch to merge. */
      fixesWaiting: number;
    };

/**
 * The chip: counting while the working tree or a week is counted, then the total and its change
 * over eight weeks. No repository and no TypeScript show none; zero shows one only while the eight
 * weeks moved (View and `W` still open the lens).
 */
export function chipOf(
  report: WorkaroundReport | null,
  counting: { week: number } | null,
  fixes: readonly FixRecord[],
): WorkaroundsChip | null {
  if (counting && (!report || report.status === 'ready')) return { kind: 'counting', week: counting.week };
  if (!report || report.status !== 'ready') return null;
  const weeks = report.weeks;
  const base = weeks.length > EIGHT_WEEKS ? weeks[weeks.length - 1 - EIGHT_WEEKS]! : null;
  const before = base?.total ?? null;
  const change =
    base === null || before === null
      ? null
      : { direction: report.total > before ? 'up' : report.total < before ? 'down' : 'same', amount: Math.abs(report.total - before), since: weekEndDay(base.weekStart) } as const;
  if (report.total === 0 && (!change || change.direction === 'same')) return null;
  const fixesWaiting = fixes.filter((fix) => fix.state === 'open' && fix.verdict?.kind === 'fixed').length;
  return { kind: 'count', count: report.total, change, fixesWaiting };
}
