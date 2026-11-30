// The goldens: the corpus answers of the Rust server, recorded on macOS and frozen to
// `tests/differential/goldens/<family>/<case>.json.gz`, so a change of any answer is seen. Comparing
// (the harness's default mode) runs the chosen server (`--a`, default rust) and compares it with the
// stored files by the same rules as two live servers; a difference passes only where
// `known-differences.json` names it (another file system or platform, or a gap the specification
// names), and an entry that no longer differs fails the run. `--goldens=write` replaces the stored
// answers with the chosen server's, except an answer a gap entry names: that one keeps the
// JavaScript server's answer, so the gap stays visible until the server builds it.
//
// What is stored is what the comparison reads: the answer lines, the server's own messages, stderr,
// exit, the folder (kind, mode, hash, and the text of a file the run changed, up to 256 KiB; a file
// still as the fixture made it keeps its hash and no text) and the repository state. Nothing in a
// golden depends on where or when it was made:
//   - the run's folder is written as `$WORK`;
//   - a hash of a root path (a project source's `sourceId` is the SHA-256 of its kind and root) is
//     written as the root's place under `$WORK`, because the same hash cannot be made elsewhere;
//   - the times of files the run wrote are written as a token, and the program's own release
//     version too, so a release changes no golden;
//   - a file's hash is the hash of its text as stored, so a file that names the folder hashes alike.
// Each worker has its own folder, so goldens are written and checked in parallel.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';

import { HarnessContext, runCaseOnServer } from './case-runner.mjs';
import { compareRuns, maskOwnTimesInText, maskOwnVersion } from './compare-runs.mjs';
import { requestCount } from './corpus.mjs';
import { judgeResults, printVerdict } from './declared-entries.mjs';
import { snapshotFolder } from './folder-snapshot.mjs';
import { FILE_SYSTEMS, exceptRulesByFamily, leftOutFor, loadKnownDifferences, loadLeftOut } from './manifest.mjs';
import { LOCALES, resolveServer } from './servers.mjs';
import { vaultRelOf } from '../../../tests/differential/support/vault-fixtures.mjs';
import { absoluteSpellings, fileSystemTraits, replaceWorkFolder, withoutRecordingLink, workFolderLiterals } from './work-folder.mjs';

const GOLDEN_DIRECTORY = ['tests', 'differential', 'goldens'];
const ROOT_KINDS = ['git', 'folder'];

/** `sha256:<hex>` of a source root as the server computes it, to a place-independent token. */
function rootDigests(workDir, folder) {
  const digests = new Map();
  const roots = new Set(['case']);
  for (const [key, entry] of folder) if (entry.kind === 'dir' && !key.includes(':')) roots.add(`case/${key.split(path.sep).join('/')}`);
  for (const root of roots) {
    for (const absolute of absoluteSpellings(workDir, root)) {
      for (const kind of ROOT_KINDS) {
        const hash = createHash('sha256');
        for (const part of [kind, absolute]) {
          hash.update(part);
          hash.update(Buffer.from([0]));
        }
        digests.set(`sha256:${hash.digest('hex')}`, `sha256:<${kind}-root $WORK/${root}>`);
      }
    }
  }
  return digests;
}

// A folder source's revision hashes the size of every file in it, and a vault inside the source holds
// logs that name the run's folder, so the revision cannot be made place-independent by naming roots.
// A case whose header says `revisionsDependOnPlace` stores those values as a token instead.
const REVISION_VALUE = /((?:sourceRevision|sourceFingerprint|fingerprint|revision)\\*":\s*\\*"sha256:)[0-9a-f]{64}/g;

function placeIndependent(text, { literals, digests, ownTimes, maskRevisions }) {
  if (typeof text !== 'string') return text;
  let result = text;
  for (const [digest, token] of digests) result = result.replaceAll(digest, token);
  result = replaceWorkFolder(result, literals);
  if (maskRevisions) result = result.replace(REVISION_VALUE, '$1<place-dependent>');
  return maskOwnTimesInText(result, ownTimes, OWN_TIME_NUMBER);
}

// A time of a file the run wrote becomes this number rather than a word, so an answer that holds it
// still parses and two answers that differ elsewhere are compared leaf by leaf. No server reports a
// file time below zero.
const OWN_TIME_NUMBER = '-1e-9';

/** A request with the times of files the run wrote (sent back from an earlier answer) as a token. */
function withoutOwnTimes(value, ownTimes) {
  if (typeof value === 'number') return ownTimes.has(value) ? '<own-file-time>' : value;
  if (Array.isArray(value)) return value.map((item) => withoutOwnTimes(item, ownTimes));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, withoutOwnTimes(item, ownTimes)]));
  return value;
}

function toGolden(run, workDir, { maskRevisions = false, fixtureHashes = new Map() } = {}) {
  const context = { literals: workFolderLiterals(workDir), digests: rootDigests(workDir, run.folder), ownTimes: run.ownTimes, maskRevisions };
  const portable = (text) => placeIndependent(text, context);
  return {
    answers: run.answers.map((answer) => ({
      step: answer.step,
      id: answer.id,
      request: answer.request
        ? withoutOwnTimes(JSON.parse(placeIndependent(JSON.stringify(answer.request), { ...context, ownTimes: new Set() })), run.ownTimes)
        : undefined,
      response: maskOwnVersion(portable(answer.response)),
      responseBytes: answer.responseBytes === undefined ? undefined : maskOwnVersion(portable(answer.responseBytes)),
      directive: answer.directive,
    })),
    serverMessages: run.serverMessages.map((message) => ({ ...message, raw: portable(message.raw), bytes: portable(message.bytes) })),
    stderr: portable(run.stderr),
    exit: run.exit,
    folder: [...run.folder].map(([name, entry]) => {
      if (entry.text === undefined) return [name, entry];
      const text = portable(entry.text);
      const sha = createHash('sha256').update(text, 'latin1').digest('hex');
      // A file still as the fixture built it needs no text: the fixture is in the repository, and
      // only a changed file has a place where it differs to show.
      if (fixtureHashes.get(name) === entry.sha) {
        const { text: _fixtureText, ...rest } = entry;
        return [name, { ...rest, size: text.length, sha }];
      }
      return [name, { ...entry, text, size: text.length, sha }];
    }),
    git: run.git === null ? null : { head: run.git.head, status: portable(run.git.status) },
  };
}

/** The sha and size of a folder entry's text as stored, the way `toGolden` computes them. */
function withTextHash(entry, text) {
  return { ...entry, text, size: text.length, sha: createHash('sha256').update(text, 'latin1').digest('hex') };
}

/**
 * A stored golden as a run to compare. Its `/private$WORK` (the real path of the macOS folder it
 * was recorded in) reads as `$WORK`, as a fresh run's does, and a file text that held it is hashed again.
 */
export function fromGolden(golden) {
  const portable = withoutRecordingLink;
  return {
    ...golden,
    answers: golden.answers.map((answer) => ({ ...answer, response: portable(answer.response), responseBytes: portable(answer.responseBytes) })),
    serverMessages: golden.serverMessages.map((message) => ({ ...message, raw: portable(message.raw), bytes: portable(message.bytes) })),
    stderr: portable(golden.stderr),
    folder: new Map(golden.folder.map(([name, entry]) => {
      if (entry.text === undefined || !entry.text.includes('/private$WORK')) return [name, entry];
      return [name, withTextHash(entry, portable(entry.text))];
    })),
    git: golden.git === null ? null : { ...golden.git, status: portable(golden.git.status) },
    ownTimes: new Set(),
    problems: [],
  };
}

/**
 * The request ids of each case whose answer a gap entry names (an entry with no file system and no
 * platform): their stored answers are the JavaScript server's and stay when the goldens are written.
 */
function gapAnswers(repoRoot) {
  const ids = new Map();
  for (const entry of loadKnownDifferences(repoRoot, { everyPlatform: true })) {
    if (entry.fileSystem !== undefined || entry.platform !== undefined || entry.where !== 'answer') continue;
    if (!ids.has(entry.case)) ids.set(entry.case, new Set());
    ids.get(entry.case).add(JSON.stringify(entry.id ?? null));
  }
  return ids;
}

/** `fresh` with the answers to `ids` taken from the golden stored at `file`, which must hold them. */
function keepingStoredAnswers(fresh, file, ids) {
  const stored = existsSync(file) ? JSON.parse(gunzipSync(readFileSync(file)).toString('utf8')) : null;
  const answers = fresh.answers.map((answer) => {
    if (!answer.request || !ids.has(JSON.stringify(answer.id ?? null))) return answer;
    const kept = stored?.answers.find((old) => old.request && JSON.stringify(old.id ?? null) === JSON.stringify(answer.id ?? null));
    if (!kept) throw new Error(`a gap entry names request ${JSON.stringify(answer.id)}, and ${file} holds no answer to keep for it`);
    return { ...answer, response: maskOwnVersion(kept.response), responseBytes: maskOwnVersion(kept.responseBytes) };
  });
  return { ...fresh, answers };
}

function goldenFile(directory, caseDef) {
  return path.join(directory, caseDef.family, `${caseDef.name}.json.gz`);
}

/** Path under the fixture to the SHA-256 of its bytes as built, keyed as a case folder is. */
function hashesOfFixture(context, fixture) {
  const hashes = new Map();
  for (const [name, entry] of snapshotFolder(context.template(fixture).dir)) if (entry.sha) hashes.set(name, entry.sha);
  return hashes;
}

/**
 * Runs the chosen server on every selected case and compares it with the stored goldens, or with
 * `write` stores its runs as the goldens. Returns the exit code.
 */
export async function runGoldens({ repoRoot, workRoot, cases, values, flags, concurrency }) {
  const writing = values.goldens === 'write' || flags.has('write');
  const directory = values['goldens-dir'] ? path.resolve(values['goldens-dir']) : path.join(repoRoot, ...GOLDEN_DIRECTORY);
  const context = new HarnessContext({ repoRoot, workRoot });
  const server = resolveServer(values.a ?? 'rust', { repoRoot, workRoot });
  const fileSystem = runFileSystem(workRoot, values['assume-file-system']);
  const leftOut = writing ? [] : loadLeftOut(repoRoot, { fileSystem });
  const fixtureHashes = new Map();
  for (const fixture of new Set(cases.map((c) => c.header.vault))) {
    // A fixture that cannot be built fails each case on it, and the rest still run.
    try {
      fixtureHashes.set(fixture, hashesOfFixture(context, fixture));
    } catch (error) {
      fixtureHashes.set(fixture, error);
    }
  }
  const except = exceptRulesByFamily(repoRoot);
  const gaps = writing ? gapAnswers(repoRoot) : new Map();
  const results = new Array(cases.length);
  let next = 0;
  const worker = async (index) => {
    const workerDir = path.join(workRoot, `golden-worker-${index}`);
    for (;;) {
      const at = next;
      next += 1;
      if (at >= cases.length) return;
      const caseDef = cases[at];
      const started = Date.now();
      const name = `${caseDef.family}/${caseDef.name}`;
      const result = { family: caseDef.family, name: caseDef.name, requests: requestCount(caseDef), labelA: 'golden', labelB: server.label, differences: [] };
      const { skip, steps: leaveOut } = leftOutFor(name, leftOut);
      if (skip) {
        console.log(`  SKIPPED   ${name}: ${skip.fileSystem}: ${skip.reason}`);
        results[at] = { ...result, skipped: skip, ms: 0 };
        continue;
      }
      let run;
      try {
        const hashes = fixtureHashes.get(caseDef.header.vault);
        if (hashes instanceof Error) throw hashes;
        run = await runCaseOnServer({ context, caseDef, server, locale: LOCALES[1], workerDir, leaveOut });
        const unused = leaveOut.filter((step) => !run.leftOut.includes(step));
        if (unused.length > 0) throw new Error(`known-differences.json leaves out ${unused.map((step) => JSON.stringify(step)).join(', ')}, which no setup step of the case plants`);
      } catch (error) {
        console.log(`  FAILED    ${name}: could not run: ${error.stack ?? error}`);
        results[at] = { ...result, broken: String(error.message ?? error), ms: Date.now() - started };
        continue;
      }
      result.leftOut = run.leftOut;
      const fresh = toGolden(run, workerDir, {
        maskRevisions: caseDef.header.revisionsDependOnPlace === true,
        fixtureHashes: fixtureHashes.get(caseDef.header.vault),
      });
      const file = goldenFile(directory, caseDef);
      if (writing) {
        const written = gaps.has(name) ? keepingStoredAnswers(fresh, file, gaps.get(name)) : fresh;
        mkdirSync(path.dirname(file), { recursive: true });
        writeFileSync(file, gzipSync(`${JSON.stringify(written)}\n`, { level: 9 }));
      } else if (!existsSync(file)) {
        result.missing = path.relative(repoRoot, file);
        console.log(`  MISSING   ${caseDef.family}/${caseDef.name}: no golden at ${result.missing}`);
      } else {
        const recorded = fromGolden(JSON.parse(gunzipSync(readFileSync(file)).toString('utf8')));
        const stored = withoutLeftOut(recorded, run.leftOut.map((step) => path.posix.normalize(path.posix.join(vaultRelOf(caseDef.header.vault), step))));
        const current = { ...fromGolden(JSON.parse(JSON.stringify(fresh))), problems: run.problems };
        result.differences = compareRuns(stored, current, { except: except[caseDef.family] ?? [] });
      }
      results[at] = { ...result, ms: Date.now() - started };
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, concurrency ?? 4) }, (_, index) => worker(index)));
  if (writing) {
    const unwritten = results.filter((result) => result.broken).length;
    console.log(`wrote ${results.length - unwritten} goldens under ${path.relative(repoRoot, directory) || directory} from ${server.label}; ${unwritten} cases could not run`);
    return unwritten > 0 ? 1 : 0;
  }
  const ran = results.filter((result) => !result.skipped && !result.broken);
  const verdict = judgeResults(ran, loadKnownDifferences(repoRoot, { fileSystem }), ran.map((result) => cases.find((c) => c.family === result.family && c.name === result.name)));
  printVerdict(verdict, { reason: 'is a known difference (known-differences.json)' });
  const missing = results.filter((result) => result.missing).length;
  const broken = results.filter((result) => result.broken);
  const skipped = results.filter((result) => result.skipped).length;
  const stepsLeftOut = ran.reduce((sum, result) => sum + (result.leftOut?.length ?? 0), 0);
  for (const result of broken) console.error(`case ${result.family}/${result.name} could not run: ${result.broken}`);
  console.log(
    `\n${ran.length} cases compared with their goldens, ${verdict.failures} differing, ` +
      `${verdict.expectedCount} known differences, ${verdict.stale.length} stale entries, ` +
      `${missing} without a golden, ${broken.length} could not run, ${skipped} skipped and ` +
      `${stepsLeftOut} setup steps left out where the file system refuses them` +
      `${fileSystem.size > 0 ? ` (${[...fileSystem].join(', ')})` : ''}, server ${server.label}`,
  );
  if (values['record-expected']) writeFileSync(values['record-expected'], `${JSON.stringify({ differences: verdict.recorded }, null, 2)}\n`);
  if (values['record-leaves']) writeFileSync(values['record-leaves'], `${JSON.stringify({ differences: verdict.leaves }, null, 2)}\n`);
  return verdict.failures > 0 || verdict.stale.length > 0 || missing > 0 || broken.length > 0 ? 1 : 0;
}

/**
 * A golden as a run that left out the setup steps planting `keys` (paths under the case folder)
 * would hold it: without those entries in the folder, and without the `git status` lines that name
 * them. Everything else of the case is still compared.
 */
export function withoutLeftOut(golden, keys) {
  if (keys.length === 0) return golden;
  const named = (name) => keys.some((key) => name === key || name.startsWith(`${key}/`));
  const inRepository = keys.filter((key) => key.startsWith('repo/')).map((key) => key.slice('repo/'.length));
  const status = golden.git?.status
    .split('\n')
    .filter((line) => !inRepository.some((key) => {
      const listed = unquotedGitPath(line.slice(3));
      return listed === key || listed === `${key}/` || listed.startsWith(`${key}/`);
    }))
    .join('\n');
  return {
    ...golden,
    folder: new Map([...golden.folder].filter(([name]) => !named(name))),
    git: golden.git === null ? null : { ...golden.git, status },
  };
}

/** A path as `git status` lists it, its C-style quotes undone (`"a\\nb"` is `a`, a line break, `b`). */
export function unquotedGitPath(listed) {
  if (!listed.startsWith('"') || !listed.endsWith('"')) return listed;
  const bytes = [];
  const body = listed.slice(1, -1);
  const escapes = { n: 10, t: 9, r: 13, a: 7, b: 8, f: 12, v: 11, '"': 34, '\\': 92 };
  for (let index = 0; index < body.length; index += 1) {
    const char = body[index];
    if (char !== '\\') {
      bytes.push(...Buffer.from(char, 'utf8'));
      continue;
    }
    const next = body[index + 1];
    if (/[0-7]/.test(next)) {
      bytes.push(Number.parseInt(body.slice(index + 1, index + 4), 8));
      index += 3;
    } else {
      bytes.push(escapes[next] ?? next.charCodeAt(0));
      index += 1;
    }
  }
  return Buffer.from(bytes).toString('utf8');
}

/**
 * The traits of the run's folder (`fileSystemTraits`), and any `--assume-file-system` names: a run
 * on this volume as if it also had them, to see what leaving a name out changes.
 */
function runFileSystem(workRoot, assumed) {
  const traits = fileSystemTraits(workRoot);
  for (const trait of assumed ? assumed.split(',') : []) {
    if (!FILE_SYSTEMS.includes(trait)) throw new Error(`--assume-file-system: unknown trait "${trait}"; known: ${FILE_SYSTEMS.join(', ')}`);
    traits.add(trait);
  }
  return traits;
}
