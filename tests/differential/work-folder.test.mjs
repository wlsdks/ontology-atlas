// The goldens were recorded on macOS, in a temporary folder reached through a link, on a file
// system that does not tell `a` from `A`. These tests hold the pieces that let the same goldens be
// compared on Linux and Windows: the folder's spellings, the link every run goes through, the
// composed names of a git listing, the permission Windows keeps, and the entries that hold only on a
// file system that keeps names apart which macOS folded.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { composedNames } from '../../scripts/mcp/differential/case-runner.mjs';
import { compareRuns } from '../../scripts/mcp/differential/compare-runs.mjs';
import { diffSnapshots } from '../../scripts/mcp/differential/folder-snapshot.mjs';
import { fromGolden, unquotedGitPath, withoutLeftOut } from '../../scripts/mcp/differential/goldens.mjs';
import { checkManifest, leftOutFor, leftOutProblems, loadDeclaredChanges, loadLeftOut } from '../../scripts/mcp/differential/manifest.mjs';
import {
  absoluteSpellings,
  fileSystemTraits,
  reachThroughLink,
  replaceWorkFolder,
  workFolderLiterals,
} from '../../scripts/mcp/differential/work-folder.mjs';
import { linkTarget, plainPowerShellError, recordedLinkTarget, setFileTimes, windowsFileTimeTicks } from './support/vault-fixtures.mjs';

const scratch = mkdtempSync(path.join(os.tmpdir(), 'oatlas-work-folder-'));
test.after(() => rmSync(scratch, { recursive: true, force: true }));

test('a path through the macOS link and its real path are both $WORK, the real one not cut to /private$WORK', () => {
  const resolve = () => ['/var/folders/x/T/w', '/private/var/folders/x/T/w'];
  const literals = workFolderLiterals('/var/folders/x/T/w', { platform: 'darwin', resolve });
  const text = 'vault /private/var/folders/x/T/w/case/vault, asked /var/folders/x/T/w/case/vault/missing';
  assert.equal(replaceWorkFolder(text, literals, { platform: 'darwin' }), 'vault $WORK/case/vault, asked $WORK/case/vault/missing');
});

test('a golden that holds /private$WORK equals a run that says $WORK, a file text included', () => {
  const answer = (root) => ({
    step: 1,
    id: 1,
    request: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'connection_info' } },
    response: JSON.stringify({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: JSON.stringify({ vaultRoot: `${root}/case/vault` }) }] } }),
  });
  const sha = (text) => createHash('sha256').update(text, 'latin1').digest('hex');
  const run = (root) => {
    const text = `{"rootPath":"${root}/case/repo"}\n`;
    return {
      answers: [answer(root)],
      serverMessages: [],
      stderr: `[ontology-atlas-mcp] connected. vault=${root}/case/vault\n`,
      exit: { code: 0, signal: null },
      folder: [['vault/.ontology-atlas/project-sources.json', { kind: 'file', mode: 0o644, text, size: text.length, sha: sha(text) }]],
      git: { head: 'abc', status: '' },
    };
  };
  const stored = fromGolden(run('/private$WORK'));
  assert.deepEqual(compareRuns(stored, fromGolden(run('$WORK'))), []);
  assert.equal(stored.stderr, '[ontology-atlas-mcp] connected. vault=$WORK/case/vault\n');
});

test('every Windows spelling of the folder is $WORK with / after it, at each escape level', () => {
  const short = 'C:\\Users\\RUNNER~1\\AppData\\Local\\Temp\\w\\through-a-link\\golden-worker-0';
  const long = 'C:\\Users\\runneradmin\\AppData\\Local\\Temp\\w\\folders\\golden-worker-0';
  const options = { platform: 'win32', resolve: () => [short, long] };
  const literals = workFolderLiterals(short, options);
  const once = (text) => JSON.stringify(text).slice(1, -1);
  const plain = [
    `${long}\\case\\repo`,
    `\\\\?\\${long}\\case\\repo`,
    `c${long.slice(1)}\\case\\repo`,
    `${long.replaceAll('\\', '/')}/case/repo`,
    `${short}\\case\\repo`,
  ];
  for (const written of plain) {
    for (const [level, text] of [[0, written], [1, once(written)], [2, once(once(written))]]) {
      assert.equal(replaceWorkFolder(`at ${text}.`, literals, options), 'at $WORK/case/repo.', `level ${level}: ${text}`);
    }
  }
  // A JSON escape after the folder itself is not a separator.
  assert.equal(replaceWorkFolder(once(`${long}\nNext`), literals, options), '$WORK\\nNext');
  // A server hashes the root with the separator of the spelling it holds.
  assert.ok(absoluteSpellings(short, 'case/repo', options).includes(`${long}\\case\\repo`));
  assert.ok(absoluteSpellings(short, 'case/repo', options).includes(`${long.replaceAll('\\', '/')}/case/repo`));
});

test('every run folder is reached through a link, so its real path is another spelling', () => {
  const root = path.join(scratch, 'linked');
  const reached = reachThroughLink(root);
  mkdirSync(path.join(reached, 'golden-worker-0'));
  assert.notEqual(realpathSync(path.join(reached, 'golden-worker-0')), path.join(reached, 'golden-worker-0'));
  assert.equal(reachThroughLink(root), reached, 'a second run in the same folder reuses the link');
});

test('a git listing names a decomposed file as the composed name macOS git lists', () => {
  const linux = '?? "src/order/weird\\nname.ts"\n?? "src/payment/cafe\\314\\201.ts"\n?? "a\\\\303\\"b"\n?? src/up';
  const macos = '?? "src/order/weird\\nname.ts"\n?? "src/payment/caf\\303\\251.ts"\n?? "a\\\\303\\"b"\n?? src/up';
  assert.equal(composedNames(linux), macos);
  assert.equal(composedNames(macos), macos);
});

function repositoryWith(entries) {
  const root = mkdtempSync(path.join(scratch, 'repo-'));
  mkdirSync(path.join(root, 'tests', 'differential'), { recursive: true });
  writeFileSync(path.join(root, 'tests', 'differential', 'declared-changes.json'), JSON.stringify({ differences: entries }));
  return root;
}

test('a file-system entry is looked for only where the run folder has its trait', () => {
  const folding = { case: 'safety/x', where: 'answer', id: 1, path: 'result.content[0].text', fileSystem: 'case-sensitive', reason: 'folded' };
  const change = { case: 'safety/x', where: 'answer', id: 2, path: 'result.content[0].text', change: 1, reason: 'row 1' };
  const root = repositoryWith([folding, change]);
  assert.deepEqual(loadDeclaredChanges(root, { fileSystem: new Set() }), [change]);
  assert.deepEqual(loadDeclaredChanges(root, { fileSystem: new Set(['normalization-sensitive']) }), [change]);
  assert.deepEqual(loadDeclaredChanges(root, { fileSystem: new Set(['case-sensitive']) }), [folding, change]);
  assert.deepEqual(loadDeclaredChanges(root, { everyPlatform: true }), [folding, change]);
});

test('an unless-file-system entry is a row looked for only where the run folder lacks its trait', () => {
  const asLetter = { case: 'safety/x', where: 'answer', id: 1, path: 'result.content[0].text', change: 75, reason: 'row 75', unlessFileSystem: 'names-refuse-backslash' };
  const windowsOnly = { case: 'safety/x', where: 'answer', id: 2, path: 'result.content[0].text', change: 68, reason: 'row 68', platform: 'win32' };
  const root = repositoryWith([asLetter, windowsOnly]);
  const elsewhere = process.platform === 'win32' ? [windowsOnly] : [];
  assert.deepEqual(loadDeclaredChanges(root, { fileSystem: new Set() }), [asLetter, ...elsewhere]);
  assert.deepEqual(loadDeclaredChanges(root, { fileSystem: new Set(['names-refuse-backslash']) }), elsewhere);
  assert.deepEqual(loadDeclaredChanges(root, { everyPlatform: true }), [asLetter, windowsOnly]);
});

test('a link to /etc/hosts is planted at a hosts file that exists, and recorded as /etc/hosts', () => {
  assert.equal(linkTarget('/etc/hosts', 'darwin'), '/etc/hosts');
  assert.equal(linkTarget('loop-b', 'win32'), 'loop-b');
  const windows = linkTarget('/etc/hosts', 'win32');
  assert.match(windows, /\\System32\\drivers\\etc\\hosts$/);
  assert.equal(recordedLinkTarget(windows, 'win32'), '/etc/hosts');
  assert.equal(recordedLinkTarget(`\\\\?\\${windows.toUpperCase()}`, 'win32'), '/etc/hosts');
  assert.equal(recordedLinkTarget('D:\\etc\\hosts', 'win32'), 'D:\\etc\\hosts');
  assert.equal(recordedLinkTarget('/private/etc/hosts', 'darwin'), '/private/etc/hosts');
  if (process.platform !== 'win32') assert.ok(existsSync(linkTarget('/etc/hosts')), 'the outside file exists here');
});

test('a case-sensitive entry names a reason and no row; an unknown file system is refused', () => {
  const repoRoot = path.resolve(import.meta.dirname, '..', '..');
  const copy = mkdtempSync(path.join(scratch, 'manifest-'));
  for (const file of [
    'tests/differential/manifest.json',
    'tests/differential/equal-except-ceiling.json',
    'docs/specs/2026-11-27-mcp-server-in-rust.md',
    'docs/.generated/mcp-surface.json',
  ]) {
    mkdirSync(path.dirname(path.join(copy, file)), { recursive: true });
    copyFileSync(path.join(repoRoot, file), path.join(copy, file));
  }
  const problemsWith = (entry) => {
    writeFileSync(path.join(copy, 'tests', 'differential', 'declared-changes.json'), JSON.stringify({ differences: [entry] }));
    return checkManifest(copy);
  };
  const folding = { case: 'safety/x', where: 'answer', id: 1, path: 'result.content[0].text', fileSystem: 'case-sensitive', reason: 'folded' };
  assert.deepEqual(problemsWith(folding), []);
  assert.match(problemsWith({ ...folding, change: 1 }).join('\n'), /names a reason and no row/);
  assert.match(problemsWith({ ...folding, reason: '' }).join('\n'), /names a reason and no row/);
  assert.match(problemsWith({ ...folding, fileSystem: 'case-insensitive' }).join('\n'), /names file system "case-insensitive"/);
  assert.deepEqual(problemsWith({ ...folding, fileSystem: 'normalization-sensitive' }), []);
  assert.deepEqual(problemsWith({ ...folding, fileSystem: '255-byte-names' }), []);
});

test('on Windows a file is compared as read-only or not, the one permission it keeps', () => {
  const file = (mode) => new Map([['vault/a.md', { kind: 'file', mode, sha: 'same' }]]);
  assert.deepEqual(diffSnapshots(file(0o644), file(0o666), { platform: 'win32' }), []);
  assert.equal(diffSnapshots(file(0o644), file(0o444), { platform: 'win32' }).length, 1);
  assert.equal(diffSnapshots(file(0o644), file(0o666), { platform: 'linux' }).length, 1);
});

test('the probe finds the traits of the folder the run uses', () => {
  const traits = fileSystemTraits(scratch);
  // The default macOS and Windows volumes fold case; Linux keeps it, and keeps NFC and NFD apart.
  if (process.platform === 'linux') {
    assert.ok(traits.has('case-sensitive') && traits.has('normalization-sensitive'), [...traits].join(', '));
  }
  if (process.platform === 'darwin' && !traits.has('case-sensitive')) {
    assert.ok(!traits.has('normalization-sensitive') && !traits.has('255-byte-names'), [...traits].join(', '));
  }
  // Windows alone of the three refuses a line break and a backslash in a name and keeps no permission bits.
  for (const trait of ['names-refuse-control-characters', 'names-refuse-backslash', 'no-permission-bits']) {
    assert.equal(traits.has(trait), process.platform === 'win32', `${trait}: ${[...traits].join(', ')}`);
  }
  assert.deepEqual(readdirSync(scratch).filter((name) => name.includes('-probe-')), [], 'the probe leaves nothing behind');
});

test('a planted time is a whole number of Windows ticks, counted past what a double holds', () => {
  // 1601 to 2023 is about 1.33e17 ticks; a double there holds every sixteenth one.
  assert.equal(windowsFileTimeTicks(1_700_000_001_000.3125), 133_444_736_010_003_125n);
  assert.equal(windowsFileTimeTicks(1_700_000_002_000.5), 133_444_736_020_005_000n);
  assert.equal(windowsFileTimeTicks(1_700_000_000_000), 133_444_736_000_000_000n);
  assert.equal(windowsFileTimeTicks(1_700_000_000_000 + 2 ** -12), null, 'no tick holds 244.140625 ns');
});

test('a planted time lands exactly, and a file that already has it is left alone', () => {
  const file = path.join(scratch, 'planted-time.md');
  writeFileSync(file, '');
  for (const ms of [1_700_000_001_000.3125, 1_700_000_002_000.5, 1_700_000_500_000.5]) {
    setFileTimes([[file, ms]]);
    assert.equal(statSync(file).mtimeMs, ms);
  }
  const before = statSync(file).atimeMs;
  setFileTimes([[file, 1_700_000_500_000.5]]);
  assert.equal(statSync(file).atimeMs, before);
});

test('a PowerShell error wrapped in CLIXML reads as its lines of text, wrapped where the console wrapped them', () => {
  // What Windows PowerShell wrote on stderr when `[IO.File]::SetLastWriteTimeUtc` missed a file.
  const clixml = '#< CLIXML\r\n<Objs Version="1.1.0.1" xmlns="http://schemas.microsoft.com/powershell/2004/04">'
    + '<S S="Error">Exception calling "SetLastWriteTimeUtc" with "2" argument(s): "Could not find file \'C:\\Temp\\_x000D__x000A_</S>'
    + '<S S="Error">w\\trailing-dot.md\'."_x000D__x000A_</S><S S="Error">At line:8 char:3_x000D__x000A_</S></Objs>';
  assert.equal(
    plainPowerShellError(clixml),
    'Exception calling "SetLastWriteTimeUtc" with "2" argument(s): "Could not find file \'C:\\Temp\\\nw\\trailing-dot.md\'."\nAt line:8 char:3',
  );
  assert.equal(plainPowerShellError('3\tAccess is denied.\r\n'), '3\tAccess is denied.');
});

test('a case or a setup step is left out only where a probe finds the trait its entry names', () => {
  const entries = [
    { case: 'survey/tree', path: '../src/weird\nname.ts', fileSystem: 'names-refuse-control-characters', reason: 'NTFS cannot hold it' },
    { case: 'survey/only-the-name', fileSystem: 'names-refuse-control-characters', reason: 'the whole case is the name' },
  ];
  assert.deepEqual(leftOutProblems(entries), []);
  assert.deepEqual(leftOutFor('survey/tree', entries), { skip: null, steps: ['../src/weird\nname.ts'] });
  assert.equal(leftOutFor('survey/only-the-name', entries).skip, entries[1]);
  assert.deepEqual(leftOutFor('survey/other', entries), { skip: null, steps: [] });

  const refused = leftOutProblems([
    { case: 'survey/tree', path: 'x', reason: 'no trait' },
    { case: 'survey/tree', fileSystem: 'windows', reason: 'not a probed trait' },
    { case: 'survey/tree', fileSystem: 'names-refuse-control-characters', reason: '' },
  ]);
  assert.equal(refused.length, 3, refused.join('\n'));
  assert.match(refused[0], /names file system "undefined"/);

  // The committed list is valid, and none of it applies on a folder that has no trait.
  const repoRoot = path.resolve(import.meta.dirname, '..', '..');
  assert.deepEqual(leftOutProblems(loadLeftOut(repoRoot, { everyPlatform: true })), []);
  assert.deepEqual(loadLeftOut(repoRoot, { fileSystem: new Set() }), []);
  assert.ok(loadLeftOut(repoRoot, { fileSystem: new Set(['names-refuse-control-characters']) }).length > 0);
});

test('a golden compared with a run that left a file out loses that file and its git status line, and nothing else', () => {
  assert.equal(unquotedGitPath('"src/order/weird\\nname.ts"'), 'src/order/weird\nname.ts');
  assert.equal(unquotedGitPath('"src/payment/caf\\303\\251.ts"'), 'src/payment/café.ts');
  assert.equal(unquotedGitPath('src/plain.ts'), 'src/plain.ts');
  const golden = {
    folder: new Map([
      ['repo/src/order/weird\nname.ts', { kind: 'file' }],
      ['repo/src/order/weird', { kind: 'file' }],
      ['repo/src/order/cancel.ts', { kind: 'file' }],
    ]),
    git: { head: 'h', status: '?? "src/order/weird\\nname.ts"\n?? src/order/weird\n M src/order/cancel.ts' },
  };
  const trimmed = withoutLeftOut(golden, ['repo/src/order/weird\nname.ts']);
  assert.deepEqual([...trimmed.folder.keys()], ['repo/src/order/weird', 'repo/src/order/cancel.ts']);
  assert.equal(trimmed.git.status, '?? src/order/weird\n M src/order/cancel.ts');
  assert.equal(withoutLeftOut(golden, []), golden);
});
