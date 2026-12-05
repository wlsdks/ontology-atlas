import type {
  AnswerCertainty,
  CertaintyStep,
  OrganizationCertainty,
  OverviewAnswer,
} from '@/shared/lib/vault-folder/native-vault/tauri-organization';

/** Every standing answer's certainty, by document, relation and what it answers, and the days a claim stays fresh. */
export interface CertaintyIndex {
  answers: ReadonlyMap<string, AnswerCertainty>;
  windowDays: number;
}

/** A link answer is told apart by its target's slug, a literal one by its words. */
const keyOf = (slug: string, says: string, to: string | null, answer: string) => `${slug}\u0000${says}\u0000${to === null ? `=${answer}` : `>${to}`}`;

/** `certainty`'s answers by the place and answer they stand on; an empty map before the read. */
export function certaintyIndex(certainty: OrganizationCertainty | null): CertaintyIndex {
  const answers = new Map<string, AnswerCertainty>();
  for (const entry of certainty?.answers ?? []) answers.set(keyOf(entry.slug, entry.says, entry.to, entry.answer), entry);
  return { answers, windowDays: certainty?.windowDays ?? 0 };
}

/** Why an answer has its step, as the facts the reason sentence is made of. */
export type CertaintyReason =
  | { kind: 'differ'; answers: string[] }
  | { kind: 'voices'; voices: number; newest: string; fresh: boolean; windowDays: number };

/**
 * The mark an answer of document `slug` under relation `says` carries: its step and why, or `null`
 * when it does not stand (a retired answer has no step) or the read has not answered yet.
 */
export function markOf(
  index: CertaintyIndex,
  slug: string,
  says: string,
  answer: OverviewAnswer,
): { step: CertaintyStep; reason: CertaintyReason } | null {
  if (!answer.standing) return null;
  const entry = index.answers.get(keyOf(slug, says, answer.to, answer.answer));
  if (!entry) return null;
  const reason: CertaintyReason = entry.step === 'differ'
    ? { kind: 'differ', answers: entry.differing.map((other) => other.answer) }
    : { kind: 'voices', voices: entry.voices.length, newest: entry.newest, fresh: entry.fresh, windowDays: index.windowDays };
  return { step: entry.step, reason };
}
