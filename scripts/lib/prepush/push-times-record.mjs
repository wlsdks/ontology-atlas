// The lines one push adds to `atlas-push-times.tsv` (format 1): each lane that ran or was skipped,
// then the push. Harness › Checks reads them; no field can carry a tab or a line break, so a
// name that could is dropped, never written raw.

export const PUSH_TIMES_NAME = 'atlas-push-times.tsv';
export const MAX_LINES = 1200;
export const KEPT_LINES = 1000;
const MAX_SECONDS = 86_400;
const MAX_BRANCHES = 5;
const MAX_BRANCH_LENGTH = 255;
const SKIP_CAUSES = new Set(['proven', 'missing']);
// Letters, digits, `_` and `-` only: a lane name is also the hook's file name for its result.
const LANE_NAME = /^[\p{L}\p{N}_-]{1,64}$/u;
// Git refuses spaces and control characters in a ref; the record relies on it, so check anyway.
const UNSAFE_IN_BRANCH = /[\s\p{Cc}]/u;
const BRANCH_PREFIX = 'refs/heads/';

/** The name as written, or null when it would break a line or name a path. */
export function laneName(name) {
  return typeof name === 'string' && LANE_NAME.test(name) ? name : null;
}

/** Whole seconds in 0..86,400; anything unreadable is 0. */
export function boundedSeconds(value) {
  const seconds = Math.floor(Number(value));
  if (!Number.isFinite(seconds) || seconds < 0) return 0;
  return Math.min(seconds, MAX_SECONDS);
}

/** The branch field for the remote refs a push updates: names without `refs/heads/`, at most 5. */
export function pushedBranches(remoteRefs) {
  const branches = [];
  for (const ref of remoteRefs) {
    if (branches.length === MAX_BRANCHES) break;
    if (typeof ref !== 'string' || !ref.startsWith(BRANCH_PREFIX)) continue;
    const branch = ref.slice(BRANCH_PREFIX.length);
    if (branch === '' || branch === '-' || branch.length > MAX_BRANCH_LENGTH || UNSAFE_IN_BRANCH.test(branch)) continue;
    if (!branches.includes(branch)) branches.push(branch);
  }
  return branches.length ? branches.join(' ') : '-';
}

/**
 * The text one push appends: a line per lane that ran (`exitCode` 0 is a pass), a line per skip,
 * then the push line. Null when the push's outcome or time is not one format 1 can hold.
 */
export function pushTimesLines({ ran, skipped, outcome, endedSeconds, seconds, remoteRefs, budgetSeconds }) {
  if (outcome !== 'pass' && outcome !== 'fail') return null;
  if (!Number.isSafeInteger(endedSeconds) || endedSeconds < 0) return null;
  const lines = [];
  for (const lane of ran) {
    const name = laneName(lane.name);
    if (name) lines.push(['lane', name, lane.exitCode === 0 ? 'pass' : 'fail', boundedSeconds(lane.seconds)]);
  }
  for (const lane of skipped) {
    const name = laneName(lane.name);
    if (name) lines.push(['lane', name, 'skip', 0, ...(SKIP_CAUSES.has(lane.cause) ? [lane.cause] : [])]);
  }
  const budget = Number.isSafeInteger(budgetSeconds) && budgetSeconds > 0 ? [budgetSeconds] : [];
  lines.push(['push', endedSeconds, outcome, boundedSeconds(seconds), pushedBranches(remoteRefs), ...budget]);
  return lines.map((fields) => `${fields.join('\t')}\n`).join('');
}

/** The hook's `name:cause` words for its skipped lanes. */
export function parseSkipped(words) {
  return String(words).split(/\s+/).filter(Boolean).map((word) => {
    const [name, cause = ''] = word.split(':');
    return { name, cause };
  });
}

const isPushLine = (line) => line.startsWith('push\t');

/**
 * Once the file holds more than 1,200 lines, its last 1,000 from the first whole push on, otherwise
 * null. A reader gives lane lines to the next push line, so a push cut in half is dropped whole;
 * the last `appendedLines` are this push's own and always kept. `fromTail`: the text is the file's
 * end read from inside it, so its first line may be cut and it is trimmed at any count. O(length).
 */
export function trimmedRecord(text, { appendedLines = 0, fromTail = false } = {}) {
  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  if (fromTail) lines.shift();
  else if (lines.length <= MAX_LINES) return null;
  const start = Math.max(lines.length - KEPT_LINES, 0);
  const kept = lines.slice(start);
  const startsWhole = start > 0 && isPushLine(lines[start - 1]);
  const firstWhole = startsWhole ? 0 : Math.min(kept.findIndex(isPushLine) + 1, kept.length - appendedLines);
  const whole = kept.slice(Math.max(firstWhole, 0));
  return whole.length ? `${whole.join('\n')}\n` : '';
}
