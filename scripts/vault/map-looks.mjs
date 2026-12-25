#!/usr/bin/env node
// Prints what the commit step `.githooks/commit-msg-map.mjs` brought in the last 30 days, and the map
// entries whose file changed since anybody looked. Reads Git; changes nothing; exit 0.

import { DAYS_JUDGED, OFF_FILE, looksIn, recentCommits, stagedEntries, stepAfter, turnedOff } from '../lib/vault/map-looks.mjs';

const NOW = {
  ask: 'asks for a look',
  quote: 'asks for the sentence that was checked, because the last looks corrected nothing or were wrong',
  off: 'turns itself off at the next commit that meets an entry: 20 commits in a row corrected nothing',
};

const entries = stagedEntries();
const { looks, behind } = looksIn(recentCommits(entries, 30), entries);
const count = (test) => looks.filter(test).length;
const step = stepAfter(looksIn(recentCommits(entries, DAYS_JUDGED), entries).sinceOff);

console.log(`[map] ${looks.length} looks at ${entries.length} entries in 30 days`);
console.log(`  corrected with the code   ${count(({ how }) => how === 'corrected')}`);
console.log(`  still true                ${count(({ how }) => how === 'still true' || how === 'quoted')}, of which later found wrong ${count(({ wrong }) => wrong)}`);
console.log(`  not read                  ${count(({ how }) => how === 'not read')}`);
console.log(`  the step now              ${turnedOff() ? `is off: ${OFF_FILE} exists` : NOW[step]}`);
console.log(`\n${behind.size} entries are behind: their file changed in 30 days and nobody looked since`);
for (const { file, id, commits } of [...behind.values()].sort((a, b) => b.commits - a.commits)) {
  console.log(`  ${String(commits).padStart(4)}  ${file}  (last ${id.slice(0, 10)})`);
}
