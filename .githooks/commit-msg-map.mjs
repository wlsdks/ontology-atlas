#!/usr/bin/env node
// Asks a commit that changes a file a map entry cites to look at that entry (`docs/ontology/**`): to
// correct it in the same commit, or to say in the message that it is still true. Told so by a rule,
// agents finished four of six; stopped here, six of six
// (`docs/improvements/ways-of-working/a-commit-looks-at-the-map.md`).
//
// It keeps nothing of its own: what it knows is in the commits, so every worktree and computer that
// fetched the same ones agrees. A fault of its own says so in one line and lets the commit through.

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { DAYS_JUDGED, OFF_FILE, git, looksIn, namedIn, recentCommits, stagedEntries, stagedWords, stepAfter, turnedOff } from '../scripts/lib/vault/map-looks.mjs';
import { matchChangedFilesToVaultNodes, oneLine } from '../scripts/lib/vault/vault-freshness-drift.mjs';

/** Shorter than this, a quoted sentence is a word or two that shows nobody read. */
const SHORTEST_SENTENCE = 25;

/** Git words these from commits that had their look, or that are folded into one before they land. */
const WORDED_BY_GIT = /^(?:(?:Revert|Reapply) "|fixup! |squash! |amend! )/;

const RED = '\u001b[31mcommit-msg\u001b[0m';
const oneSpace = (text) => text.replace(/\s+/g, ' ').trim();
const proseOf = (note) => oneSpace(note.replace(/^---\r?\n[^]*?\n---\r?\n/, ''));

/**
 * The entries this message still owes a look. `textOf` gives an entry's staged text.
 * @param {'ask' | 'quote'} step
 */
function notLookedAt({ met, message, step, textOf }) {
  const named = namedIn(message);
  return met.filter(({ slug, file }) => {
    const { how, sentence } = named.get(slug) ?? {};
    if (how === 'not read') return false;
    if (how !== 'quoted') return step === 'quote' || !how;
    return oneSpace(sentence).length < SHORTEST_SENTENCE || !proseOf(textOf(file)).includes(oneSpace(sentence));
  });
}

function formatStop({ left, step, messageFile, gone }) {
  const quote = step === 'quote';
  return `${[
    '',
    `${RED}  this commit changes code the map describes. Read what the map says of it.`,
    '',
    ...left.flatMap(({ file, slug, matchedFiles }) => [
      `    ${file}`,
      `        describes    ${matchedFiles.join(', ')}${gone.has(file) ? '  (gone from there: correct the path if it moved; if not, /ontology-sync takes the entry out)' : ''}`,
      `        if all true  still true: ${slug}${quote ? ' "<the sentence you checked>"' : ''}`,
      '',
    ].map(oneLine)),
    '  Read each entry against the code as it is after your change. Then, for each one:',
    '  - A sentence is wrong, also one that was wrong before you came: correct it and git add it. Without',
    '    an Atlas server, edit the words in the file; a new entry or a link does need the server.',
    '  - Every sentence is true: put its "still true" line in the commit message, a line for each entry.',
    ...(quote ? [
      '    Copy the sentence your change comes closest to, word for word, between the quotes: the last',
      '    looks corrected nothing or were wrong, so the line alone no longer counts.',
    ] : []),
    '  - It cannot wait (main is broken, somebody is stuck): write "not read: <slug>" instead. The commit',
    '    goes in, and `pnpm map:looks` lists the entry as behind until somebody reads it.',
    '  Never write "still true" for an entry you did not read: the next agent works from it.',
    '',
    '  Then run the same git commit again, with its -a, --amend or file names; if it names files, name',
    '  the entry\'s file too. Your message is kept. Add the line to it and give it in place of -m with',
    `      -F "${messageFile}"   (and -e, if you wrote it in an editor)`,
    '',
  ].join('\n')}\n`;
}

function formatOff(left) {
  return `${[
    '',
    `${RED}  the step that asks for a look at the map turns itself off.`,
    '',
    '  20 commits in a row looked, copied the sentence they checked, and corrected nothing: the map is',
    '  right, or looking finds nothing. Run git fetch and commit again first, since another session may',
    '  have turned it off already. Then read what this commit meets. If a sentence is wrong, correct it',
    '  and git add it: the commit goes in, and the step stays on.',
    '',
    ...left.map(({ file, matchedFiles }) => oneLine(`      ${file}  (${matchedFiles.join(', ')})`)),
    '',
    '  If all of it is true, add an empty file to this commit. Then no commit is asked again, here or in',
    '  any other copy, and deleting the file turns the step on:',
    '',
    `      touch ${OFF_FILE} && git add ${OFF_FILE}`,
    '',
    '  Tell the owner in your report that the step turned itself off. `pnpm map:looks` still lists the',
    '  entries that are behind. For a commit that cannot wait, "not read: <slug>" in the message is enough.',
    '',
  ].join('\n')}\n`;
}

function check(messageFile) {
  const message = readFileSync(messageFile, 'utf8').split(/^. -+ >8 -+$/m)[0].split('\n').filter((line) => !line.startsWith('#')).join('\n').trim();
  if (message === '' || WORDED_BY_GIT.test(message)) return '';
  if (existsSync(git('rev-parse', '--git-path', 'MERGE_HEAD').trim())) return '';

  const fields = git('diff', '--cached', '--name-status', '--no-renames', '-z').split('\0');
  const status = new Map(fields.flatMap((letter, index) => (index % 2 === 0 && letter ? [[fields[index + 1], letter]] : [])));
  const entries = stagedEntries();
  const met = matchChangedFilesToVaultNodes(entries, [...status.keys()]);
  if (met.length === 0) return '';
  const corrected = stagedWords();
  const owed = met.filter(({ file }) => !corrected.has(file));
  if (owed.length === 0 || turnedOff()) return '';

  const step = stepAfter(looksIn(recentCommits(entries, DAYS_JUDGED), entries).sinceOff);
  if (step === 'off') {
    const named = namedIn(message);
    const left = owed.filter(({ slug }) => named.get(slug)?.how !== 'not read');
    return left.length === 0 ? '' : formatOff(left);
  }
  const left = notLookedAt({ met: owed, message, step, textOf: (file) => git('show', `:${file}`) });
  const gone = new Set(entries.filter(({ frontmatter }) => status.get(frontmatter.path) === 'D').map(({ file }) => file));
  return left.length === 0 ? '' : formatStop({ left, step, messageFile: resolve(messageFile), gone });
}

if (import.meta.main && process.argv[2]) {
  let stop = '';
  try {
    stop = check(process.argv[2]);
  } catch (error) {
    process.stderr.write(`[commit-msg] the look at the map failed and holds nothing back: ${oneLine(String(error?.message ?? error).split('\n')[0])}\n`);
  }
  process.stderr.write(stop);
  process.exit(stop ? 1 : 0);
}
