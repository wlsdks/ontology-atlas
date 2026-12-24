import { readFileSync } from 'node:fs';
import path from 'node:path';

import { changedCases } from '../fail-first/changed-tests.mjs';
import { changesBetween, runnerOf } from '../fail-first/fix-plan.mjs';
import { quarantinedVitestFiles, readQuarantine } from '../../lib/ci/quarantine.mjs';

/** A test under one of these is a sample another test reads, never run by itself. */
const SAMPLE = /(?:^|\/)(?:__fixtures__|fixtures)\//;
/** Why a changed test file is not repeated here; the first that fits. */
const LEFT_OUT = [
  [/^tests\/e2e\//, 'a browser spec: repeat it with `pnpm exec playwright test <spec> --repeat-each=3`'],
  [/\.perf\.test\.tsx?$/, 'a measurement: runs beside each other would change what it measures'],
];

const durations = (root) => {
  try {
    const { files } = JSON.parse(readFileSync(path.join(root, 'scripts/data/vitest-file-durations.json'), 'utf8'));
    return new Map(Object.entries(files).map(([key, seconds]) => [key.slice(key.indexOf(':') + 1), seconds]));
  } catch {
    return new Map();
  }
};

/**
 * The test files `base..head` adds or changes, most to prove first: a new file, then the number of
 * new or edited cases, so what a limit leaves out is what changed least. A file that only moved is
 * no change. `leftOut` holds the changed test files no pass runs, each with why.
 */
export function changedTestFiles({ git, root, base, head = 'HEAD' }) {
  const quarantined = new Set(quarantinedVitestFiles(readQuarantine({ root })));
  const seconds = durations(root);
  const show = (revision, file) => git(['show', `${revision}:${file}`], { allowFail: true }) ?? '';
  const files = [];
  const leftOut = [];
  for (const change of changesBetween(git, base, head)) {
    const runner = change.status === 'D' || change.sameContent ? null : runnerOf(change.path);
    if (!runner || SAMPLE.test(change.path)) continue;
    const why = LEFT_OUT.find(([pattern]) => pattern.test(change.path))?.[1]
      ?? (quarantined.has(change.path) ? 'quarantined: it runs after the merge, on main, without failing the run' : null);
    if (why) {
      leftOut.push({ path: change.path, why });
      continue;
    }
    const old = change.from ? [{ path: change.from, source: show(base, change.from) }] : [];
    const cases = changedCases(change.path, show(head, change.path), old).length;
    files.push({ path: change.path, runner, isNew: change.from === null, cases, seconds: seconds.get(change.path) ?? null });
  }
  files.sort((a, b) => Number(b.isNew) - Number(a.isNew) || b.cases - a.cases || (a.path < b.path ? -1 : 1));
  return { files, leftOut };
}
