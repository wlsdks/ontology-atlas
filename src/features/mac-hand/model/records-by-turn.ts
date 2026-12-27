import type { HandRecord } from '../contract';

/** One turn of a conversation: the message that began it, when this page saw it begin, and what the hand answered in it. */
export interface TurnOfRecords {
  id: string;
  /** `null` for a turn that began before this page watched. */
  beganAtMs: number | null;
  answers: readonly unknown[];
  /** Whether its agent called the hand at all. */
  usedHand: boolean;
}

const RECORD_LINE = /^atlas-record: ([\w-]+)$/gm;
/** An answer is replaced whenever its call changes, so what was read of one stays true. */
const readOf = new WeakMap<object, readonly string[]>();

function recordIdsIn(answer: unknown): readonly string[] {
  if (typeof answer === 'string') return [...answer.matchAll(RECORD_LINE)].map((found) => found[1]!);
  if (typeof answer !== 'object' || answer === null) return [];
  const known = readOf.get(answer);
  if (known) return known;
  const ids = Object.values(answer).flatMap(recordIdsIn);
  readOf.set(answer, ids);
  return ids;
}

/**
 * Which records stand under which turn, by the turn's message. An answer of the hand names its record;
 * one that names none, such as a turn that only looked, belongs to the turn seen running when it began.
 * In a conversation opened again no turn was seen running, and a press that was stopped has no answer:
 * those go by their order between the records that are placed. A record no turn can claim is left out.
 */
export function recordsByTurn(turns: readonly TurnOfRecords[], records: readonly HandRecord[]): ReadonlyMap<string, readonly HandRecord[]> {
  const byTurn = new Map<string, HandRecord[]>();
  if (records.length === 0) return byTurn;
  const named = new Map(turns.flatMap((turn, at) => turn.answers.flatMap(recordIdsIn).map((id) => [id, at] as const)));
  const inOrder = records.toSorted((one, other) => Date.parse(one.startedAt) - Date.parse(other.startedAt));
  const places = inOrder.map((record) => {
    const seen = turns.findLastIndex(({ beganAtMs }) => beganAtMs !== null && beganAtMs <= Date.parse(record.startedAt));
    return named.get(record.id) ?? (seen < 0 ? null : seen);
  });
  placeByOrder(turns, places);
  for (const [n, record] of inOrder.entries()) {
    const turn = turns[places[n] ?? -1]?.id;
    if (turn !== undefined) byTurn.set(turn, [...(byTurn.get(turn) ?? []), record]);
  }
  return byTurn;
}

/** Fills each run of records without a place, where as many turns between its neighbours used the hand and have no record. */
function placeByOrder(turns: readonly TurnOfRecords[], places: (number | null)[]): void {
  const taken = new Set(places);
  for (let start = 0; start < places.length; start += 1) {
    if (places[start] !== null) continue;
    let end = start;
    while (end < places.length && places[end] === null) end += 1;
    const after = places[start - 1] ?? -1;
    const before = places[end] ?? turns.length;
    const free = turns.flatMap(({ usedHand }, at) => (usedHand && at > after && at < before && !taken.has(at) ? [at] : []));
    if (free.length === end - start) places.splice(start, free.length, ...free);
    start = end;
  }
}
