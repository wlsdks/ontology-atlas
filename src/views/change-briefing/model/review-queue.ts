import { isSettled, isShownWhole, type RecheckEdit, type RecheckReadingOfAgent } from '@/features/library-rounds';
import type { CitedCode } from '@/shared/contract/document-recheck';
import type { RecheckRow } from './recheck';
import { rowKey, type RecheckTriage } from './recheck-triage';

/**
 * What a question is answered from: what an agent said of it (`wrong`, `unsure`), a person's own mark,
 * a file that is gone, changes that only tidied code, how much of the cited lines changed, or neither
 * known. `unread`: the agent has still to read it.
 */
export type HeapName = 'wrong' | 'unsure' | 'unread' | 'decide' | 'gone' | 'tidy' | 'small' | 'large' | 'other';

const HEAP_ORDER: readonly HeapName[] = ['wrong', 'unsure', 'decide', 'small', 'tidy', 'gone', 'large', 'other', 'unread'];
/** Past half of its cited lines, a description is read against new code rather than a change. */
const SMALL_CHANGE_SHARE = 0.5;

export interface Question {
  key: string;
  row: RecheckRow;
  /** What an agent said of it, while the document and its code are still the ones it read. */
  reading: RecheckReadingOfAgent | null;
}

/** What agents said, by `documentOf`. */
export interface AgentReadings {
  byDocument: ReadonlyMap<string, RecheckReadingOfAgent>;
  /** A handover reads on, or left some unread: those stand apart. */
  leavesUnread: boolean;
}
export const NO_READINGS: AgentReadings = { byDocument: new Map(), leavesUnread: false };

export interface Heap {
  name: HeapName;
  questions: readonly Question[];
}

/** By `documentOf`. */
export type CitedByDocument = ReadonlyMap<string, CitedCode>;

export const documentOf = (row: Pick<RecheckRow, 'docSlug'>) => (row.docSlug === null ? null : `${row.docSlug}.md`);

export type CitedCount = Record<'total' | 'changed' | 'added', number>;

/** The cited lines of a document, all its places together; `null` when it cites none. O(places). */
export function citedCount(code: CitedCode | undefined): CitedCount | null {
  if (!code || code.places.length === 0) return null;
  return code.places.reduce((sum, place) => ({
    total: sum.total + place.end - place.start + 1,
    changed: sum.changed + place.changed,
    added: sum.added + place.added,
  }), { total: 0, changed: 0, added: 0 });
}

const changedShare = ({ total, changed, added }: CitedCount) => (changed + added) / total;

const newFirst = (one: Question, other: Question) => Number(other.row.isNew ?? false) - Number(one.row.isNew ?? false);

/** The questions of the list in the order they are asked: what the last check found new, then the least to read, in each heap. O(rows log rows). */
export function reviewHeaps(triage: RecheckTriage, cited: CitedByDocument, readings: AgentReadings = NO_READINGS): Heap[] {
  const heaps = new Map<HeapName, { question: Question; share: number }[]>(HEAP_ORDER.map((name) => [name, []]));
  for (const { tier, groups } of [triage.first, triage.tidy]) {
    for (const row of groups.flatMap((group) => group.rows)) {
      const reading = readings.byDocument.get(documentOf(row) ?? '') ?? null;
      const count = citedCount(cited.get(documentOf(row) ?? ''));
      const share = count === null ? 0 : changedShare(count);
      heaps.get(agentHeapOf(row, reading, readings.leavesUnread) ?? heapOf(row, tier === 'tidy', count))!.push({ question: { key: rowKey(row), row, reading }, share });
    }
  }
  return HEAP_ORDER.flatMap((name) => {
    const asked = heaps.get(name)!;
    if (asked.length === 0) return [];
    return [{ name, questions: asked.sort((one, other) => newFirst(one.question, other.question) || one.share - other.share).map(({ question }) => question) }];
  });
}

/** `null` where no agent's word sorts the row: it asks about more than its code, or a person took the mark back. */
function agentHeapOf(row: RecheckRow, reading: RecheckReadingOfAgent | null, leavesUnread: boolean): HeapName | null {
  if (row.reason !== 'stale' || row.pathGone) return null;
  if (reading?.concept.outcome === 'outdated') return 'wrong';
  if (reading?.concept.outcome === 'left') return 'unsure';
  return leavesUnread && (reading === null || !isSettled(reading)) ? 'unread' : null;
}

/** What an agent found wrong or could not tell of the question; one it called right and that is asked again has nothing to say. */
export const findingOf = ({ reading }: Question) => (reading && reading.concept.outcome !== 'accurate' ? reading.concept : null);

/** What an agent would write in the question's document; none where it found no words to change, or where a person could not see all of them. */
export function editsOf({ reading }: Question): readonly RecheckEdit[] {
  const edits = reading?.concept.outcome === 'outdated' ? reading.concept.edits ?? [] : [];
  return edits.every(isShownWhole) ? edits : [];
}

function heapOf(row: RecheckRow, onlyTidied: boolean, count: CitedCount | null): HeapName {
  if (row.reason !== 'stale') return 'decide';
  if (row.pathGone) return 'gone';
  if (onlyTidied) return 'tidy';
  if (count === null) return 'other';
  return changedShare(count) <= SMALL_CHANGE_SHARE ? 'small' : 'large';
}

/** The question a visit opens on: one the last check found new, whichever heap it is in, else the first. O(questions). */
export function openingQuestion(listed: readonly Question[]): Question | undefined {
  return listed.find(({ row }) => row.isNew && row.checkedOn === undefined) ?? listed[0];
}

/** Whether the question `key` left the list, or stays on it with a check it did not have. O(questions). */
export function isAnswered(key: string, stood: readonly Question[], now: readonly Question[]): boolean {
  const before = stood.find((question) => question.key === key);
  const after = now.find((question) => question.key === key);
  return after === undefined || (before !== undefined && before.row.checkedOn === undefined && after.row.checkedOn !== undefined);
}

/** What follows the question `gone`: the next open one of its heap, else the one before, else the next heap's, else a checked one. O(questions). */
export function questionAfter(gone: string, stood: readonly Heap[], now: readonly Heap[]): Question | undefined {
  const left = new Map(now.flatMap((heap) => heap.questions).map((question) => [question.key, question]));
  const at = stood.findIndex((heap) => heap.questions.some(({ key }) => key === gone));
  if (at < 0) return undefined;
  const own = stood[at]!.questions.map(({ key }) => key);
  const place = own.indexOf(gone);
  const near = [
    ...own.slice(place + 1),
    ...own.slice(0, place).reverse(),
    ...[...stood.slice(at + 1), ...stood.slice(0, at)].flatMap((heap) => heap.questions.map(({ key }) => key)),
  ];
  const following = near.flatMap((key) => left.get(key) ?? []);
  return following.find(({ row }) => row.checkedOn === undefined) ?? following[0];
}
