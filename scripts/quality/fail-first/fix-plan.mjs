import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { changedCases } from './changed-tests.mjs';

const FIX_SUBJECT = /^fix(?:\([^)]*\))?!?:/;
const SCRIPT_TEST = /\.(?:test|spec)\.[cm]?[jt]sx?$/;

/** Files that serve tests: they stay as the fix left them, since the old code never had them. */
const TEST_SIDE = [
  SCRIPT_TEST,
  /(?:^|\/)tests\//,
  /(?:^|\/)(?:__tests__|__fixtures__|__mocks__|fixtures)\//,
  /\.fixture\.[cm]?[jt]sx?$/,
  /^vitest\.(?:config|setup)\.[cm]?[jt]s$/,
  /^playwright\.config\.ts$/,
];
/** History and plans: no test judges them, so a fix that changes nothing else has no old code. */
const NO_PRODUCT = [/^docs\/(?:records|specs)\//, /^CHANGELOG\.md$/];

function isTestSide(file) {
  return TEST_SIDE.some((pattern) => pattern.test(file));
}

/** Who runs a test file here: `vitest`, `node`, or `playwright`, which this command only names. */
export function runnerOf(file) {
  if (!SCRIPT_TEST.test(file)) return null;
  if (/^tests\/e2e\//.test(file)) return 'playwright';
  return /\.[cm]js$/.test(file) ? 'node' : 'vitest';
}

/** The files `from..to` changes: `{ status, from, path }`, `from` null for an added one. */
export function changesBetween(git, from, to) {
  const fields = git(['diff', '--name-status', '-M', '-z', from, to]).split('\0').filter(Boolean);
  const files = [];
  for (let at = 0; at < fields.length;) {
    const mark = fields[at++];
    const old = fields[at++];
    files.push({
      status: mark[0],
      from: mark[0] === 'A' ? null : old,
      path: /^[RC]/.test(mark) ? fields[at++] : old,
      sameContent: mark === 'R100' || mark === 'C100',
    });
  }
  return files;
}

/**
 * The fixes of `base..head`, oldest first. Each is judged against its own parent, which is the base
 * for a branch with one fix: against the base, a later fix of this branch's own mistake would look
 * untested, because the base never had the mistake.
 */
export function planFixes({ git, root, base, head }) {
  const commits = git(['log', '--no-merges', '--reverse', '--format=%H%x09%s', `${base}..${head}`]).split('\n').filter(Boolean)
    .map((line) => ({ sha: line.slice(0, 40), subject: line.slice(41) }))
    .filter(({ subject }) => FIX_SUBJECT.test(subject));
  return commits.map((commit) => planFix({ git, root, ...commit })).filter(Boolean);
}

function planFix({ git, root, sha, subject }) {
  const parent = git(['rev-parse', '--verify', '--quiet', `${sha}^`], { allowFail: true })?.trim();
  if (!parent) return null;
  const files = changesBetween(git, parent, sha);
  const show = (revision, file) => git(['show', `${revision}:${file}`], { allowFail: true }) ?? '';
  const oldTests = files.filter((file) => file.from && SCRIPT_TEST.test(file.from)).map((file) => ({ path: file.from, source: show(parent, file.from) }));
  const tests = [];
  const notChecked = [];
  for (const file of files) {
    if (file.status === 'D') continue;
    if (file.path.endsWith('.rs')) {
      const names = addedRustTests(git(['diff', '--unified=0', parent, sha, '--', file.path]));
      if (names.length) notChecked.push({ path: file.path, kind: 'Rust', command: rustCommand(root, file.path, names) });
      continue;
    }
    const runner = runnerOf(file.path);
    if (!runner) continue;
    const cases = changedCases(file.path, show(sha, file.path), oldTests);
    if (cases.length === 0) continue;
    if (runner === 'playwright') {
      notChecked.push({ path: file.path, kind: 'Playwright', command: `pnpm build:unless-built && PLAYWRIGHT_STATIC=1 pnpm exec playwright test ${file.path}` });
    } else tests.push({ path: file.path, runner, cases });
  }
  const product = files.filter((file) => !isTestSide(file.path) && !NO_PRODUCT.some((pattern) => pattern.test(file.path)));
  return { sha, subject, parent, tests, notChecked, testOnly: product.length === 0, testSide: files.filter((file) => isTestSide(file.path)) };
}

/** The names of the `#[test]` functions whose signature a diff adds. */
function addedRustTests(diff) {
  const added = diff.split('\n').filter((line) => line.startsWith('+') && !line.startsWith('+++')).map((line) => line.slice(1)).join('\n');
  return [...added.matchAll(/#\[(?:\w+::)?test\b[^\n]*\n(?:\s*#\[[^\n]*\n)*\s*(?:async\s+)?fn\s+(\w+)/g)].map((match) => match[1]);
}

function rustCommand(root, file, names) {
  let directory = path.posix.dirname(file);
  while (directory !== '.' && !existsSync(path.join(root, directory, 'Cargo.toml'))) directory = path.posix.dirname(directory);
  const manifest = path.join(root, directory, 'Cargo.toml');
  const crate = existsSync(manifest) ? /^name\s*=\s*"([^"]+)"/m.exec(readFileSync(manifest, 'utf8'))?.[1] : null;
  const shown = names.length > 3 ? '' : ` ${names.join(' ')}`;
  return `pnpm rust:test -- -p ${crate ?? '<crate>'}${shown}`;
}
