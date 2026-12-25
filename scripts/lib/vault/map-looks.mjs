// What Git remembers of the looks `.githooks/commit-msg-map.mjs` asks for: a commit that changes the
// file a map entry cites corrects the entry, or says in its message what became of it.

import { execFileSync } from 'node:child_process';

import { matchChangedFilesToVaultNodes } from './vault-freshness-drift.mjs';

export const MAP = 'docs/ontology';

/** The line that turned the step off for good. A repaired step takes a new line, so the old one stops counting. */
export const OFF = 'map step: off';

const LOOKS_READ = 20;

/** An entry's text with one of these keys in front is an address or a link, not a sentence. */
const FIELD = /^(?:---$|[a-z_]+:|\s*$)/;
const NAMED = /^ *(still true|not read): *(\S+)(?:\s+"([^]*?)")? *$/gm;

export const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 256e6, stdio: ['ignore', 'pipe', 'pipe'] });

function gitOrNothing(...args) {
  try {
    return git(...args);
  } catch (error) {
    if (error.status === 1) return '';
    throw error;
  }
}

/** Every staged entry that names a slug, a kind and a file. */
export function stagedEntries() {
  const entries = new Map();
  for (const line of gitOrNothing('grep', '--cached', '-E', '^(kind|path|slug): ', '--', `${MAP}/*.md`).split('\n')) {
    const found = /^(.+?\.md):(kind|path|slug): *"?([^"]+?)"? *$/.exec(line);
    if (!found) continue;
    const [, file, key, value] = found;
    const entry = entries.get(file) ?? { file, frontmatter: {} };
    entry.frontmatter[key] ??= value;
    entries.set(file, entry);
  }
  return [...entries.values()].map((entry) => ({ ...entry, slug: entry.frontmatter.slug })).filter(({ slug, frontmatter }) => slug && frontmatter.kind && frontmatter.path);
}

/** What a message says of each entry it names: slug to `{ how, sentence }`. */
export function namedIn(message) {
  return new Map([...message.matchAll(NAMED)].map(([, words, slug, sentence]) => [
    slug,
    { how: words === 'not read' ? 'not read' : sentence ? 'quoted' : 'still true', sentence },
  ]));
}

/**
 * The looks in `commits`, oldest first in and out. A look is one entry met by one commit that changes
 * its file; `wrong` marks one that called the entry true before somebody reworded it with that file
 * unchanged. `behind` holds the entries whose file changed after the last look.
 */
export function looksIn(commits, entries) {
  const looks = [];
  const behind = new Map();
  const unproved = new Map();
  for (const { id, message, files, reworded } of commits) {
    const met = new Set(matchChangedFilesToVaultNodes(entries, files).map(({ slug }) => slug));
    const named = namedIn(message);
    for (const { slug, file } of entries) {
      const changed = files.includes(file);
      if (!met.has(slug)) {
        if (!changed) continue;
        behind.delete(slug);
        if (reworded.has(file) && unproved.has(slug)) unproved.get(slug).wrong = true;
        unproved.delete(slug);
        continue;
      }
      unproved.delete(slug);
      const how = changed ? 'corrected' : named.get(slug)?.how;
      if (how) looks.push({ id, slug, how, wrong: false });
      if (how && how !== 'not read') behind.delete(slug);
      else behind.set(slug, { file, id, commits: (behind.get(slug)?.commits ?? 0) + 1 });
      if (how === 'still true' || how === 'quoted') unproved.set(slug, looks.at(-1));
    }
  }
  return { looks, behind };
}

/**
 * What the newest looks say of the step itself. `ask` for a look; `quote` once 20 in a row corrected
 * nothing or two were wrong; `off` once 20 in a row corrected nothing though each was asked to quote.
 */
export function stepAfter(looks) {
  const newest = looks.slice(-LOOKS_READ);
  const nothingCorrected = newest.length === LOOKS_READ && newest.every(({ how }) => how !== 'corrected');
  if (nothingCorrected && newest.every(({ how }) => how !== 'still true')) return 'off';
  return nothingCorrected || newest.filter(({ wrong }) => wrong).length >= 2 ? 'quote' : 'ask';
}

const here = () => ['HEAD', 'origin/main'].filter((ref) => gitOrNothing('rev-parse', '-q', '--verify', `${ref}^{commit}`));

export const turnedOff = () => gitOrNothing('log', '-1', '--format=%h', `--grep=^${OFF}$`, ...here(), '--').trim();

/** The commits of the last `days`, here and on `origin/main`, that touch the map or a file it cites. */
export function recentCommits(entries, days) {
  const since = [`--since=${days}.days`, '--no-merges', '--reverse', '--no-renames'];
  const refs = here();
  const reworded = new Map();
  let id;
  let file;
  for (const line of git('log', ...since, '-p', '-U0', '--format=%x01%H', ...refs, '--', `${MAP}/*.md`).split('\n')) {
    if (line.startsWith('\u0001')) id = line.slice(1);
    else if (line.startsWith('--- ')) file = line.slice('--- a/'.length);
    else if (line.startsWith('-') && !FIELD.test(line.slice(1))) reworded.set(id, (reworded.get(id) ?? new Set()).add(file));
  }
  const cited = entries.map(({ frontmatter }) => `:(literal)${frontmatter.path}`);
  return git('log', ...since, '--name-only', '--format=%x01%H%x02%B%x02', ...refs, '--', MAP, ...cited)
    .split('\u0001').slice(1).map((record) => {
      const [commit, message, files] = record.split('\u0002');
      return { id: commit, message, files: files.split('\n').filter(Boolean), reworded: reworded.get(commit) ?? new Set() };
    });
}
