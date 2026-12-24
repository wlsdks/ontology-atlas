import type { JobEntry, JobRules } from '@/shared/contract/organization';

import { isTouched, latestCases, without, type JobWork, type Settled, type Touch } from './job-work';
import { blankKey } from './result-text';

/** What was typed about a rule and what rests on it, under the rule's number in a file written again. */
export function underNumbers(work: JobWork, numbers: ReadonlyMap<number, number>): JobWork {
  const underNew = (typed: Readonly<Record<string, string>>) => Object.fromEntries(Object.entries(typed).map(([key, words]) => {
    const [, before, rule] = /^(correct:)(\d+)$/u.exec(key) ?? [];
    return [before ? `${before}${numbers.get(Number(rule)) ?? rule}` : key, words];
  }));
  const { panel } = work;
  const renumbered = (rules: readonly number[]) => rules.flatMap((rule) => numbers.get(rule) ?? []);
  const cases = work.cases.map((one) => ({ ...one, result: one.result && { ...one.result, used: renumbered(one.result.used), rules: renumbered(one.result.rules) } }));
  return { ...work, resigned: {}, cases, drafts: underNew(work.drafts), deciders: underNew(work.deciders), panel: panel?.kind === 'correct' ? { ...panel, rule: numbers.get(panel.rule) ?? panel.rule } : panel };
}

/** Two rules that say the same of the same thing are one, whoever signed it and whatever its number. */
const same = (a: JobEntry) => (b: JobEntry) => a.isJobSentence === b.isJobSentence && a.words === b.words && (a.isJobSentence || blankKey(a.about) === blankKey(b.about));

/**
 * The job under `rules` as its file holds them after a change this page did not make. A result of the
 * latest press that rests on a rule that went, or asks what a new one says, waits to be done again;
 * nothing starts by itself. Also what the change touches, for a result still on its way.
 */
export function underRules(work: JobWork, rules: JobRules): { work: JobWork; touches: readonly Touch[] } {
  const next = { ...work, name: rules.name, rules };
  if (!work.rules) return { work: next, touches: [] };
  const before = work.rules.rules;
  const numbers = new Map(before.flatMap((rule) => {
    const now = rules.rules.find(same(rule));
    return now ? [[rule.number, now.number] as const] : [];
  }));
  const gone = before.filter((rule) => !numbers.has(rule.number));
  const come = rules.rules.filter((rule) => !before.some(same(rule)));
  // What a result calls a rule by may be the number it had under another name.
  const names = (number: number): number[] => [number, ...(work.resigned[number] === undefined ? [] : names(work.resigned[number]))];
  for (const { number } of before) for (const name of names(number)) if (numbers.has(number)) numbers.set(name, numbers.get(number)!);
  if (gone.length === 0 && come.length === 0 && [...numbers].every(([old, now]) => old === now)) return { work: next, touches: [] };
  const touches: Touch[] = [
    ...gone.flatMap((rule): Touch[] => (rule.isJobSentence ? [{ all: true }] : names(rule.number).map((number) => ({ rule: number })))),
    ...come.filter((rule) => !rule.isJobSentence).map((rule) => ({ blank: blankKey(rule.about) })),
  ];
  const again = latestCases(work).filter((one) => touches.some((touch) => isTouched(one, touch))).map(({ id }) => id);
  let settled: Readonly<Record<string, Settled>> = work.settled;
  for (const rule of gone) settled = without(settled, blankKey(rule.about));
  for (const rule of come) if (rule.question !== null) settled = { ...settled, [blankKey(rule.about)]: { words: rule.words } };
  return { work: { ...underNumbers(next, numbers), settled, left: [...new Set([...work.left, ...again])].sort((a, b) => a - b) }, touches };
}
