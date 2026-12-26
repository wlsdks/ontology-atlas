import type { AskedQuestion } from '@/shared/contract/task-asks';

/** What a person has written or picked for one request. It stays through leaving the screen. */
export interface Draft {
  reason: string;
  /** By question, the places of the options picked. */
  picks: Readonly<Record<number, readonly number[]>>;
  /** By question, the person's own words. */
  own: Readonly<Record<number, string>>;
}

export const NO_DRAFT: Draft = { reason: '', picks: {}, own: {} };

/** What each question gets, or `null` until every one has an answer. */
export function picksOf(questions: readonly AskedQuestion[], draft: Draft): string[][] | null {
  const picked = questions.map((question, at) => {
    const options = (draft.picks[at] ?? []).toSorted((a, b) => a - b).map((option) => question.options[option]!.label);
    const own = ownIn(draft, at, question.takesSeveral);
    return own ? [...options, own] : options;
  });
  return picked.every((each) => each.length > 0) ? picked : null;
}

/** The person's own words that count as an answer: beside a picked option of a single choice they only stand there. */
export const ownIn = (draft: Draft, at: number, takesSeveral: boolean): string => (takesSeveral || !draft.picks[at]?.length ? (draft.own[at]?.trim() ?? '') : '');

/** How many questions of a choice have an answer. */
export const answeredIn = (draft: Draft, questions: number): number => Array.from({ length: questions }, (_, at) => at).filter((at) => draft.picks[at]?.length || draft.own[at]?.trim()).length;

/** The draft after a press on an option: a second one in a single choice takes the place of the first. Own words stay written. */
export function picking(draft: Draft, at: number, option: number, takesSeveral: boolean): Pick<Draft, 'picks'> {
  const now = draft.picks[at] ?? [];
  const picks = takesSeveral ? (now.includes(option) ? now.filter((one) => one !== option) : [...now, option]) : [option];
  return { picks: { ...draft.picks, [at]: picks } };
}

export function writingOwn(draft: Draft, at: number, words: string, takesSeveral: boolean): Pick<Draft, 'picks' | 'own'> {
  const picks = takesSeveral || !words.trim() ? draft.picks : { ...draft.picks, [at]: [] };
  return { picks, own: { ...draft.own, [at]: words } };
}
