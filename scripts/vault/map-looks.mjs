#!/usr/bin/env node
// Prints what the commit step `.githooks/commit-msg-map.mjs` brought in the last 30 days, and the map
// entries whose file changed since anybody looked. Reads Git; changes nothing; exit 0.

import { looksIn, recentCommits, stagedEntries, stepAfter, turnedOff } from '../lib/vault/map-looks.mjs';

const NOW = {
  ask: 'asks for a look',
  quote: 'asks for the sentence that was checked, because the last looks corrected nothing or were wrong',
  off: 'turns itself off at the next commit that meets an entry: the last 20 looks corrected nothing',
};

const entries = stagedEntries();
const { looks, behind } = looksIn(recentCommits(entries, 30), entries);
const count = (test) => looks.filter(test).length;
const off = turnedOff();

console.log(`[map] ${looks.length} looks at ${entries.length} entries in 30 days`);
console.log(`  corrected with the code   ${count(({ how }) => how === 'corrected')}`);
console.log(`  still true                ${count(({ how }) => how === 'still true' || how === 'quoted')}, of which later found wrong ${count(({ wrong }) => wrong)}`);
console.log(`  not read                  ${count(({ how }) => how === 'not read')}`);
console.log(`  the step now              ${off ? `is off since commit ${off}` : NOW[stepAfter(looks)]}`);
console.log(`\n${behind.size} entries are behind: their file changed after the last look`);
for (const { file, id, commits } of [...behind.values()].sort((a, b) => b.commits - a.commits)) {
  console.log(`  ${String(commits).padStart(4)}  ${file}  (last ${id.slice(0, 10)})`);
}
