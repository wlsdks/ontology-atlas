/**
 * What one changed test did on the code from before its fix:
 *
 * - `fails`: an assertion, a DOM query or a wait failed, or the old code threw: the test sees the fix.
 * - `unloadable`: it asked for a name, a file or a mock the old code lacks, so no behaviour was judged.
 * - `passes`: it held on the old code.
 * - `unjudged`: it ran nowhere, or fails with the fix in place too, so the failure says nothing.
 */
const MISSING_NAME = [
  /does not provide an export named/,
  /Failed to resolve import|Cannot find (?:module|package)|ERR_MODULE_NOT_FOUND/,
  /Failed to load url|Transform failed|Does the file exist\?/,
  // Vitest hands a test `undefined` for a name its module lacks, and a changed signature reads the same.
  /\bis not a (?:function|constructor)\b/,
  /No "[^"]+" export is defined on the "[^"]+" mock/,
  /Element type is invalid: expected a string .* but got: undefined/,
];

function isMissingName(error) {
  return MISSING_NAME.some((pattern) => pattern.test(error.message));
}

const RANK = ['fails', 'unloadable', 'passes'];

/** One verdict for a case, whose `each` rows and subtests are several results. */
export function caseVerdict(test, file) {
  const inside = (file?.tests ?? []).filter((row) => row.line >= test.line && row.line <= test.endLine && row.state !== 'skipped');
  if (inside.length === 0) {
    const missing = file?.errors.find(isMissingName);
    if (missing) return { verdict: 'unloadable', why: firstLine(missing.message) };
    return { verdict: 'unjudged', why: file?.errors.length ? firstLine(file.errors[0].message) : 'it did not run' };
  }
  const judged = inside.map((row) => {
    if (row.state !== 'failed') return { verdict: 'passes', why: '' };
    const missing = row.errors.find(isMissingName);
    const error = missing ?? row.errors[0];
    return { verdict: missing ? 'unloadable' : 'fails', why: error ? firstLine(`${error.name ? `${error.name}: ` : ''}${error.message}`) : '' };
  });
  return judged.sort((a, b) => RANK.indexOf(a.verdict) - RANK.indexOf(b.verdict))[0];
}

function firstLine(text) {
  const lines = String(text).split('\n').map((line) => line.trim()).filter(Boolean);
  const line = lines.find((part) => /^\w*Error\b/.test(part)) ?? lines[0] ?? '';
  return line.length > 160 ? `${line.slice(0, 157)}...` : line;
}
