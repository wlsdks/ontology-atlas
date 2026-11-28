// What a declared entry excuses. An entry names one path of an answer and excuses that path and
// everything below it: `result.content[0].text#/checks` excuses `.../text#/checks/2/status`, and
// `result.content[0].text` excuses the whole text. Another request, another case and another kind
// of difference are never excused.
import { formatDifference } from './compare-runs.mjs';

const BELOW = new Set(['.', '[', '#', '/']);

/** Whether `declared` is `actual` or a path above it, cut at a path boundary (`#/2` is not `#/20`). */
function pathCovers(declared, actual) {
  if (declared === actual) return true;
  return declared !== '' && actual.startsWith(declared) && BELOW.has(actual[declared.length]);
}

const sameId = (entry, difference) =>
  JSON.stringify(entry.id ?? null) === JSON.stringify(difference.where === 'answer' ? difference.id ?? null : null);

/** Whether a declared or known-difference entry excuses this difference of this case. */
export function entryExcuses(entry, caseName, difference) {
  if (entry.case !== caseName || entry.where !== difference.where || !sameId(entry, difference)) return false;
  const path = difference.path ?? '';
  return difference.where === 'answer' ? pathCovers(entry.path, path) : entry.path === path;
}

/** The paths that stand for a whole answer: its result, its content, its text, its structured content. */
const WHOLE_ANSWER = /^(?:result|error|result\.content|result\.content\[\d+\](?:\.text)?|result\.structuredContent)$/;

/**
 * An entry that names the whole text of an answer excuses every difference inside it. The path
 * alone cannot tell a text that holds JSON from a plain sentence (a refusal), so an entry for such
 * a sentence is counted too.
 */
function isWholeAnswerEntry(entry) {
  return entry.where === 'answer' && WHOLE_ANSWER.test(entry.path);
}

/** One line for the check command: how many entries name a whole answer, and which cases. */
export function describeWholeAnswerEntries(entries) {
  const whole = entries.filter(isWholeAnswerEntry);
  const cases = new Set(whole.map((entry) => entry.case));
  const line = `${whole.length} of ${entries.length} declared entries are whole-answer entries (they excuse every difference inside the answer)`;
  return whole.length === 0 ? line : `${line}, in ${cases.size} ${cases.size === 1 ? 'case' : 'cases'}`;
}

export const entryKey = (entry) => `${entry.case}|${entry.where}|${JSON.stringify(entry.id ?? null)}|${entry.path}`;

function entryOf(caseName, difference) {
  return {
    case: caseName,
    where: difference.where,
    ...(difference.where === 'answer' ? { id: difference.id } : {}),
    path: difference.path ?? '',
  };
}

function clipValue(text) {
  const value = String(text ?? '');
  return value.length > 400 ? `${value.slice(0, 400)}... (${value.length} chars)` : value;
}

/**
 * Sorts every difference of a run into excused and not. A case fails on one difference no entry
 * excuses; an entry for a case that ran and excused nothing is stale, because a declared change
 * that no longer appears is either fixed or hidden.
 * @param {{ family: string, name: string, differences: object[] }[]} results
 * @param {object[]} entries
 * @param {{ family: string, name: string }[]} cases the cases that ran
 */
export function judgeResults(results, entries, cases) {
  const used = new Set();
  const recorded = [];
  const leaves = [];
  const unexcused = [];
  let expectedCount = 0;
  for (const result of results) {
    const name = `${result.family}/${result.name}`;
    const own = [];
    for (const difference of result.differences) {
      recorded.push(entryOf(name, difference));
      const excusedBy = entries.flatMap((entry, index) => (entryExcuses(entry, name, difference) ? [index] : []));
      leaves.push({ ...entryOf(name, difference), kind: difference.kind, a: clipValue(difference.a), b: clipValue(difference.b), excused: excusedBy.length > 0 });
      for (const index of excusedBy) used.add(index);
      if (excusedBy.length > 0) expectedCount += 1;
      else own.push(difference);
    }
    if (own.length > 0) unexcused.push({ result, differences: own });
  }
  const ran = new Set(cases.map((c) => `${c.family}/${c.name}`));
  const stale = entries.filter((entry, index) => !used.has(index) && ran.has(entry.case));
  recorded.sort((x, y) => entryKey(x).localeCompare(entryKey(y), 'en'));
  return { unexcused, failures: unexcused.length, expectedCount, stale, recorded, leaves };
}

/** Prints every difference no entry excuses, then every stale entry. */
export function printVerdict(verdict, { reason }) {
  for (const { result, differences } of verdict.unexcused) {
    for (const difference of differences) {
      console.log(`\n${formatDifference(difference, { family: result.family, caseName: result.name, labelA: result.labelA, labelB: result.labelB })}`);
    }
  }
  if (verdict.unexcused.length === 0 && verdict.expectedCount > 0) console.log(`\nevery other difference ${reason}`);
  for (const entry of verdict.stale) console.error(`declared entry ${entryKey(entry)} no longer differs; remove it`);
}
