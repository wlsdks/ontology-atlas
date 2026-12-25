#!/usr/bin/env node
// Asks a commit that changes a file a map entry cites to look at that entry (`docs/ontology/**`): to
// correct it in the same commit, or to say in the message that it is still true. Told so by a rule,
// agents finished four of six; stopped here, three of three
// (`docs/improvements/ways-of-working/a-commit-looks-at-the-map.md`).
//
// It reads only Git, and what it remembers is in the messages, so every worktree and computer agrees.
// A fault of its own says so in one line and lets the commit through.

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { MAP, OFF, git, looksIn, namedIn, recentCommits, stagedEntries, stepAfter, turnedOff } from '../scripts/lib/vault/map-looks.mjs';
import { computeVaultFreshnessDrift } from '../scripts/lib/vault/vault-freshness-drift.mjs';
import { GENERATED_SUBJECT } from './commit-msg-language.mjs';

/** Twenty looks are less than a day of work here; more days only cost the commit time. */
const DAYS_READ = 10;

/** Shorter than this, a quoted sentence is a word or two that shows nobody read. */
const SHORTEST_SENTENCE = 25;

const oneSpace = (text) => text.replace(/\s+/g, ' ').trim();

/**
 * The entries this message still owes a look. `textOf` gives an entry's staged text.
 * @param {'ask' | 'quote'} step
 */
export function notLookedAt({ met, message, step, textOf }) {
  const named = namedIn(message);
  return met.filter(({ slug, file }) => {
    const { how, sentence } = named.get(slug) ?? {};
    if (how === 'not read') return false;
    if (step === 'ask') return !how;
    return how !== 'quoted' || oneSpace(sentence).length < SHORTEST_SENTENCE || !oneSpace(textOf(file)).includes(oneSpace(sentence));
  });
}

export function formatStop({ left, step, messageFile, gone = new Set() }) {
  const quote = step === 'quote';
  return `${[
    '',
    '\u001b[31mcommit-msg\u001b[0m  this commit changes code the map describes. Read what the map says of it.',
    '',
    ...left.flatMap(({ file, slug, matchedFiles }) => [
      `    ${file}`,
      `        describes    ${matchedFiles.join(', ')}${matchedFiles.some((path) => gone.has(path)) ? '  (moved or removed here: correct the entry\'s path)' : ''}`,
      `        if all true  still true: ${slug}${quote ? ' "<the sentence you checked>"' : ''}`,
      '',
    ]),
    '  Read each entry against the code as it is after your change. Then, for each one:',
    '  - A sentence is wrong, also one that was wrong before you came: correct it in the file, git add',
    '    it, commit again. No Atlas server is needed for that; a new entry or a link does need it.',
    '  - Every sentence is true: put its "still true" line in the commit message, on a line of its own.',
    ...(quote ? [
      '    Copy the sentence of the entry your change comes closest to, word for word, in the quotes. The',
      '    last looks corrected nothing or were wrong, so the line alone no longer counts. Use a message',
      '    file (git commit -F): a shell runs what stands between backquotes.',
    ] : []),
    '  - It cannot wait (main is broken, somebody is stuck): write "not read: <slug>" instead. The commit',
    '    goes in, and the entry stays on the list `pnpm map:looks` prints until somebody reads it.',
    '',
    `  Your message is kept. To go on from it: git commit -e -F "${messageFile}"`,
    '  Never write "still true" for an entry you did not read: the next agent works from it.',
    '',
  ].join('\n')}\n`;
}

export function formatOff() {
  return `${[
    '',
    '\u001b[31mcommit-msg\u001b[0m  the step that asks for a look at the map turns itself off.',
    '',
    '  The last 20 looks corrected nothing, though each was asked for the sentence it checked. To say so',
    '  once for every copy of this repository, put this line in the commit message, on a line of its own:',
    '',
    `      ${OFF}`,
    '',
    '  No commit is asked again once it has it. Tell the owner in your report that the step turned itself',
    '  off; `pnpm map:looks` still lists the entries that are behind.',
    '',
  ].join('\n')}\n`;
}

function check(messageFile) {
  const message = readFileSync(messageFile, 'utf8').split('\n').filter((line) => !line.startsWith('#')).join('\n').trim();
  if (message === '' || GENERATED_SUBJECT.test(message)) return '';
  if (existsSync(git('rev-parse', '--git-path', 'MERGE_HEAD').trim())) return '';

  const changed = git('diff', '--cached', '--name-status', '--no-renames', '-z').split('\0');
  const status = new Map(changed.flatMap((letter, index) => (index % 2 === 0 && letter ? [[changed[index + 1], letter]] : [])));
  const entries = stagedEntries();
  const met = computeVaultFreshnessDrift({ docs: entries, changedFiles: [...status.keys()], vaultDir: MAP }).staleNodes;
  const saysOff = message.split('\n').includes(OFF);
  if ((met.length === 0 && !saysOff) || turnedOff()) return '';

  const step = stepAfter(looksIn(recentCommits(entries, DAYS_READ), entries).looks);
  if (step === 'off') return saysOff || met.length === 0 ? '' : formatOff();
  if (saysOff) return `\n\u001b[31mcommit-msg\u001b[0m  leave the line "${OFF}" out: it turns the step off for everybody, and only the step asks for it.\n\n`;
  const left = notLookedAt({ met, message, step, textOf: (file) => git('show', `:${file}`) });
  const gone = new Set([...status].filter(([, letter]) => letter === 'D').map(([path]) => path));
  return left.length === 0 ? '' : formatStop({ left, step, messageFile: resolve(messageFile), gone });
}

if (import.meta.main && process.argv[2]) {
  let stop = '';
  try {
    stop = check(process.argv[2]);
  } catch (error) {
    process.stderr.write(`[commit-msg] the look at the map failed and holds nothing back: ${String(error?.message ?? error).split('\n')[0]}\n`);
  }
  process.stderr.write(stop);
  process.exit(stop ? 1 : 0);
}
