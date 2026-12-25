// What Git remembers of the looks `.githooks/commit-msg-map.mjs` asks for: a commit that changes the
// file a map entry cites corrects the entry, or says in its message what became of it.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

import { matchChangedFilesToVaultNodes } from './vault-freshness-drift.mjs';

const MAP = 'docs/ontology';
const NOTES = `${MAP}/*.md`;

/** The file that turns the step off for every copy of the repository. Deleting it turns the step on. */
export const OFF_FILE = '.githooks/commit-msg-map.off';

const LOOKS_READ = 20;

/** Twenty looks are less than a day of work here; more days only cost the commit time. */
export const DAYS_JUDGED = 10;

/** A line of an entry that is a field, a link or empty, and no sentence. */
const FIELD = /^(?:---$|[a-z_]+:|\s*$)/;
const NAMED = /^[ \t]*(?:[-*] )?(still true|not read): *`?([^\s`]+?)`?[.,;]?(?:[ \t]*\n?[ \t]*"([^]*?)"[.,;]?)?[ \t]*$/gim;

/** A person's own Git settings must not change what is read below: one of them would find no entry at all. */
const PLAIN = [
  'color.ui=false', 'color.grep=false', 'color.diff=false', 'grep.lineNumber=false', 'grep.column=false',
  'grep.patternType=basic', 'diff.noprefix=false', 'diff.mnemonicPrefix=false', 'diff.srcPrefix=a/', 'diff.dstPrefix=b/',
  'log.showSignature=false', 'core.quotePath=false',
].flatMap((setting) => ['-c', setting]);

export const git = (...args) => execFileSync('git', [...PLAIN, ...args], { encoding: 'utf8', maxBuffer: 256e6, stdio: ['ignore', 'pipe', 'pipe'] });

/** `ref` alone in a list, or none before the first commit, or where nothing was fetched. */
function existing(ref) {
  try {
    git('rev-parse', '-q', '--verify', `${ref}^{commit}`);
    return [ref];
  } catch {
    return [];
  }
}

export const turnedOff = () => git('ls-files', '--', OFF_FILE) !== '' || existing('origin/main').some((ref) => git('ls-tree', '--name-only', ref, '--', OFF_FILE) !== '');

/** Every staged entry that names a slug, a kind and a file. */
export function stagedEntries() {
  const entries = new Map();
  for (const line of git('grep', '--cached', '-E', '^(kind|path|slug): ', '--', NOTES).split('\n')) {
    const found = /^(.+?\.md):(kind|path|slug): *(["']?)(.+?)\3 *$/.exec(line);
    if (!found) continue;
    const [, file, key, , value] = found;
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
    { how: words.toLowerCase() === 'not read' ? 'not read' : sentence ? 'quoted' : 'still true', sentence },
  ]));
}

/** The entry files of a `-U0` diff in which a sentence or the cited path changed, and those that lost a sentence. */
export function wordsChangedIn(diff) {
  const corrected = new Set();
  const reworded = new Set();
  let file;
  for (const line of diff.split('\n')) {
    const name = /^(?:---|\+\+\+) (?:[ab]\/(.+?)|\/dev\/null)\t?$/.exec(line);
    if (name) file = name[1] ?? file;
    else if (/^[-+]/.test(line)) {
      const sentence = !FIELD.test(line.slice(1));
      if (sentence || line.startsWith('path:', 1)) corrected.add(file);
      if (sentence && line.startsWith('-')) reworded.add(file);
    }
  }
  return { corrected, reworded };
}

export const stagedWords = () => wordsChangedIn(git('diff', '--cached', '--no-ext-diff', '--no-renames', '-w', '-U0', '--', NOTES)).corrected;

/**
 * The looks in `commits`, oldest first in and out. A look is one entry met by one commit that changes
 * its file; `wrong` marks one that called the entry true before a commit of documents alone reworded it,
 * so no other code can be the reason. `behind` holds the entries whose file changed after the last look,
 * `sinceOff` the looks after the step was last turned off or on.
 */
export function looksIn(commits, entries) {
  const looks = [];
  const behind = new Map();
  const unproved = new Map();
  let start = 0;
  for (const { id, message, files, corrected, reworded } of commits) {
    const met = new Set(matchChangedFilesToVaultNodes(entries, files).map(({ file }) => file));
    const named = namedIn(message);
    const documentsAlone = files.every((changed) => changed.endsWith('.md'));
    if (files.includes(OFF_FILE)) start = looks.length;
    for (const { slug, file } of entries) {
      if (!met.has(file)) {
        if (!corrected.has(file)) continue;
        behind.delete(slug);
        if (reworded.has(file) && documentsAlone && unproved.has(slug)) unproved.get(slug).wrong = true;
        unproved.delete(slug);
        continue;
      }
      unproved.delete(slug);
      const how = corrected.has(file) ? 'corrected' : named.get(slug)?.how;
      if (how) looks.push({ id, slug, how, wrong: false });
      if (how && how !== 'not read') behind.delete(slug);
      else behind.set(slug, { file, id, commits: (behind.get(slug)?.commits ?? 0) + 1 });
      if (how === 'still true' || how === 'quoted') unproved.set(slug, looks.at(-1));
    }
  }
  return { looks, behind, sinceOff: looks.slice(start) };
}

/**
 * What the newest looks say of the step itself. `ask` for a look; `quote` once 20 commits in a row
 * corrected nothing or two were wrong; `off` once 20 in a row corrected nothing with every sentence
 * quoted. One commit counts once however many entries it met: a formatter meets them all. An entry not
 * read says nothing of whether reading helps.
 */
export function stepAfter(looks) {
  const commits = Map.groupBy(looks.filter(({ how }) => how !== 'not read'), ({ id }) => id);
  const newest = [...commits.values()].slice(-LOOKS_READ).map((met) => ({
    how: ['corrected', 'still true'].find((how) => met.some((look) => look.how === how)) ?? 'quoted',
    wrong: met.some(({ wrong }) => wrong),
  }));
  const nothingCorrected = newest.length === LOOKS_READ && newest.every(({ how }) => how !== 'corrected');
  if (nothingCorrected && newest.every(({ how }) => how === 'quoted')) return 'off';
  return nothingCorrected || newest.filter(({ wrong }) => wrong).length >= 2 ? 'quote' : 'ask';
}

/** Git shows a commit at the edge of a shallow clone as one that adds every file. */
function shallowEdge() {
  const list = git('rev-parse', '--git-path', 'shallow').trim();
  return new Set(existsSync(list) ? readFileSync(list, 'utf8').split('\n').filter(Boolean) : []);
}

/** The commits of the last `days`, here and on `origin/main`, that touch the map or a file it cites. */
export function recentCommits(entries, days) {
  const range = [`--since=${days}.days`, '--no-merges', '--reverse', '--no-renames'];
  const refs = ['HEAD', 'origin/main'].flatMap(existing);
  if (refs.length === 0) return [];
  const words = new Map(git('log', ...range, '--no-ext-diff', '-w', '-p', '-U0', '--format=%x00%H', ...refs, '--', NOTES)
    .split('\0').slice(1).map((commit) => [commit.slice(0, commit.indexOf('\n')), wordsChangedIn(commit)]));
  const cited = entries.map(({ frontmatter }) => frontmatter.path).filter((path) => !/^\/|(?:^|\/)\.\.(?:\/|$)/.test(path));
  const fields = git('log', ...range, '--full-diff', '--name-only', '--format=%x00%H%x00%B%x00', ...refs, '--', MAP, OFF_FILE, ...cited.map((path) => `:(literal)${path}`)).split('\0').slice(1);
  const edge = shallowEdge();
  return Array.from({ length: fields.length / 3 }, (_, index) => fields.slice(index * 3, index * 3 + 3))
    .filter(([id]) => !edge.has(id))
    .map(([id, message, files]) => ({ id, message, files: files.split('\n').filter(Boolean), ...(words.get(id) ?? wordsChangedIn('')) }));
}
