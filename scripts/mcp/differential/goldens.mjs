// The goldens: the corpus answers the JavaScript server gave before it was deleted, frozen to
// `tests/differential/goldens/<family>/<case>.json.gz`, so the Rust server still has something to
// equal. Comparing (the harness's default mode) runs the chosen server (`--a`, default rust) and
// compares it with the stored files by the same rules as two live servers; a difference passes only
// where `declared-changes.json` names it, and an entry that no longer differs fails the run.
// `--goldens=write` replaces the stored answers with the chosen server's: a case recorded again
// stops being the JavaScript server's reference, and its declared entries then fail as stale.
//
// What is stored is what the comparison reads: the answer lines, the server's own messages, stderr,
// exit, the folder (kind, mode, hash, and the text of a file the run changed, up to 256 KiB; a file
// still as the fixture made it keeps its hash and no text) and the repository state. Nothing in a
// golden depends on where or when it was made:
//   - the run's folder is written as `$WORK`;
//   - a hash of a root path (a project source's `sourceId` is the SHA-256 of its kind and root) is
//     written as the root's place under `$WORK`, because the same hash cannot be made elsewhere;
//   - the times of files the run wrote are written as a token;
//   - a file's hash is the hash of its text as stored, so a file that names the folder hashes alike.
// Each worker has its own folder, so goldens are written and checked in parallel.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';

import { HarnessContext, runCaseOnServer } from './case-runner.mjs';
import { compareRuns, maskOwnTimesInText } from './compare-runs.mjs';
import { requestCount } from './corpus.mjs';
import { judgeResults, printVerdict } from './declared-entries.mjs';
import { snapshotFolder } from './folder-snapshot.mjs';
import { exceptRulesByFamily, loadDeclaredChanges } from './manifest.mjs';
import { LOCALES, resolveServer } from './servers.mjs';
import { absoluteSpellings, isCaseSensitive, replaceWorkFolder, withoutRecordingLink, workFolderLiterals } from './work-folder.mjs';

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
      response: portable(answer.response),
      responseBytes: answer.responseBytes === undefined ? undefined : portable(answer.responseBytes),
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
  const fixtureHashes = new Map();
  for (const fixture of new Set(cases.map((c) => c.header.vault))) fixtureHashes.set(fixture, hashesOfFixture(context, fixture));
  const except = exceptRulesByFamily(repoRoot);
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
      const run = await runCaseOnServer({ context, caseDef, server, locale: LOCALES[1], workerDir });
      const fresh = toGolden(run, workerDir, {
        maskRevisions: caseDef.header.revisionsDependOnPlace === true,
        fixtureHashes: fixtureHashes.get(caseDef.header.vault),
      });
      const file = goldenFile(directory, caseDef);
      const result = { family: caseDef.family, name: caseDef.name, requests: requestCount(caseDef), labelA: 'golden', labelB: server.label, differences: [] };
      if (writing) {
        mkdirSync(path.dirname(file), { recursive: true });
        writeFileSync(file, gzipSync(`${JSON.stringify(fresh)}\n`, { level: 9 }));
      } else if (!existsSync(file)) {
        result.missing = path.relative(repoRoot, file);
        console.log(`  MISSING   ${caseDef.family}/${caseDef.name}: no golden at ${result.missing}`);
      } else {
        const stored = fromGolden(JSON.parse(gunzipSync(readFileSync(file)).toString('utf8')));
        const current = { ...fromGolden(JSON.parse(JSON.stringify(fresh))), problems: run.problems };
        result.differences = compareRuns(stored, current, { except: except[caseDef.family] ?? [] });
      }
      results[at] = { ...result, ms: Date.now() - started };
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, concurrency ?? 4) }, (_, index) => worker(index)));
  if (writing) {
    console.log(`wrote ${results.length} goldens under ${path.relative(repoRoot, directory) || directory} from ${server.label}`);
    return 0;
  }
  const verdict = judgeResults(results, loadDeclaredChanges(repoRoot, { caseSensitive: isCaseSensitive(workRoot) }), cases);
  printVerdict(verdict, { reason: 'differs as the specification declares (declared-changes.json)' });
  const missing = results.filter((result) => result.missing).length;
  console.log(
    `\n${results.length} cases compared with their goldens, ${verdict.failures} differing, ` +
      `${verdict.expectedCount} declared differences, ${verdict.stale.length} stale entries, ` +
      `${missing} without a golden, server ${server.label}`,
  );
  if (values['record-expected']) writeFileSync(values['record-expected'], `${JSON.stringify({ differences: verdict.recorded }, null, 2)}\n`);
  if (values['record-leaves']) writeFileSync(values['record-leaves'], `${JSON.stringify({ differences: verdict.leaves }, null, 2)}\n`);
  return verdict.failures > 0 || verdict.stale.length > 0 || missing > 0 ? 1 : 0;
}
