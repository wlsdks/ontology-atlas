/**
 * What a finished check step says: nothing but its retried tests when it passed, the cause when it
 * failed. A whole run printed over a megabyte, which hid the few lines a reader needs.
 */

/** Where each runner starts naming its failures, the most telling first. */
const FAILURE_STARTS = [
  /^⎯+ (?:Failed (?:Tests|Suites)|Unhandled Errors)/,
  /^✖ failing tests:/,
  /^ {2}1\) .+ › /,
  /^error(?:\[E\d+\])?: /,
  /^ +(?:TRY \d+ )?(?:FAIL|TIMEOUT|SIG[A-Z]+) \[/,
  /\berror TS\d+: /,
];
const FROM_START = 80;
const FROM_END = 20;
const WITHOUT_A_START = 60;
const RETRIED = /^\s*(?:FLAKY\b|\d+ flaky\b)/;
const RETRIED_LINES = 10;

// eslint-disable-next-line no-control-regex -- terminal colour codes start with the escape character
const COLOUR = /\u001b\[[0-9;]*m/g;
const linesOf = (text) => text.replace(COLOUR, '').trimEnd().split('\n');

/** The part of a failed step's output that names the cause: O(lines). */
export function failureExcerpt(text) {
  const lines = linesOf(text);
  const start = FAILURE_STARTS.map((pattern) => lines.findIndex((line) => pattern.test(line))).find((index) => index >= 0);
  if (start === undefined) return lines.slice(-WITHOUT_A_START).join('\n');
  const headEnd = start + FROM_START;
  const tailStart = Math.max(headEnd, lines.length - FROM_END);
  const left = tailStart - headEnd;
  return [...lines.slice(start, headEnd), ...(left > 0 ? [`  … ${left} more lines`] : []), ...lines.slice(tailStart)].join('\n');
}

/** A passed step's lines about tests that passed only on a retry, or an empty string. */
export function retriedTests(text) {
  return linesOf(text).filter((line) => RETRIED.test(line)).slice(0, RETRIED_LINES).join('\n');
}
