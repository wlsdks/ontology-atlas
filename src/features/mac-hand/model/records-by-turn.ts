import type { HandRecord } from '../contract';

/** One turn of a conversation: the message that began it, when this page saw it begin, and what its tools answered. */
export interface TurnOfRecords {
  id: string;
  /** `null` for a turn that began before this page watched. */
  beganAtMs: number | null;
  answers: readonly unknown[];
}

const RECORD_LINE = /atlas-record: ([\w-]+)/g;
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
 * A record no turn on screen can claim is left out.
 */
export function recordsByTurn(turns: readonly TurnOfRecords[], records: readonly HandRecord[]): ReadonlyMap<string, readonly HandRecord[]> {
  const byTurn = new Map<string, HandRecord[]>();
  if (records.length === 0) return byTurn;
  const turnOf = new Map(turns.flatMap((turn) => turn.answers.flatMap(recordIdsIn).map((id) => [id, turn.id] as const)));
  for (const record of records) {
    const startedAt = Date.parse(record.startedAt);
    const turn = turnOf.get(record.id) ?? turns.findLast(({ beganAtMs }) => beganAtMs !== null && beganAtMs <= startedAt)?.id;
    if (turn !== undefined) byTurn.set(turn, [...(byTurn.get(turn) ?? []), record]);
  }
  return byTurn;
}
