#!/usr/bin/env node
/**
 * `pnpm conflicts:resolve`: merges a ref into this branch without committing, settles what a machine
 * can, and writes the rest as one packet into the Git folder. `--check` then says whether the result
 * kept every line both sides wrote. Exit 0 nothing left, 1 something left or lost, 2 could not run.
 */
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { changedPaths, createGit, splitNul } from '../lib/landing/conflicts/git.mjs';
import { checkKept } from '../lib/landing/conflicts/keep-check.mjs';
import { describeFile, renderPacket } from '../lib/landing/conflicts/packet.mjs';
import { findMergiraf, generatorOf, planMerge, settleText } from '../lib/landing/conflicts/settle.mjs';

const HELP = `Usage:
  pnpm conflicts:resolve [-- --onto=origin/main] [--dry-run]
  pnpm conflicts:resolve -- --check ["--dropped=<file>:<reason>"]...

Merge a ref into this branch with --no-commit, settle generated files and what
mergiraf (optional, on PATH or ATLAS_MERGIRAF) merges without losing a line, and
write a packet of the rest. --dry-run writes only that packet, into the Git
folder. --check compares the merge in progress with both sides; --dropped accepts
one file's loss and prints the line for the commit body. Never commits, pushes
or takes a side.
Exit 0 = nothing left, 1 = something left or lost, 2 = could not run.`;

const TAG = '[conflicts]';
const MERGIRAF_MISSING = `${TAG} mergiraf is not installed, so every text conflict is left to you; \`brew install mergiraf\` or ATLAS_MERGIRAF=<path> lets it settle about one in three files`;

export function parseArgs(argv) {
  const args = { onto: 'origin/main', dryRun: false, check: false, dropped: new Map() };
  for (const arg of argv) {
    if (arg === '--') continue;
    if (arg === '--help' || arg === '-h') return { help: true };
    if (arg === '--dry-run') args.dryRun = true;
    else if (arg === '--check') args.check = true;
    else if (arg.startsWith('--onto=')) args.onto = arg.slice('--onto='.length);
    else if (arg.startsWith('--dropped=')) {
      const [, file, reason] = /^--dropped=([^:]+):\s*(\S[\s\S]*)$/.exec(arg) ?? [];
      if (!file) throw new Error('--dropped needs the file and why: "--dropped=<file>:<reason>"');
      args.dropped.set(file, reason);
    } else throw new Error(`unknown argument: ${arg}`);
  }
  if (args.dropped.size > 0 && !args.check) throw new Error('--dropped belongs to --check');
  return args;
}

const gitPath = (git, name) => path.resolve(git.root, git.line('rev-parse', '--git-path', name));
const unmerged = (git) => splitNul(git.out(['diff', '--name-only', '--diff-filter=U', '-z']));
const plural = (count, noun) => `${count} ${noun}${count === 1 ? '' : 's'}`;

function fetchRef(git, io, onto) {
  const [, remote, branch] = /^([^/]+)\/(.+)$/.exec(onto) ?? [];
  if (!remote || git.run(['remote', 'get-url', remote]).status !== 0) return;
  if (git.run(['fetch', '--quiet', remote, branch]).status === 0) return;
  io.log(`${TAG} could not fetch ${onto}; using the copy of ${git.line('log', '-1', '--format=%cr', onto)}`);
}

/** The tree a commit of everything in the worktree would hold; the real index stays as it is. */
function worktreeTree(git) {
  const folder = mkdtempSync(path.join(tmpdir(), 'atlas-conflicts-index-'));
  try {
    const index = path.join(folder, 'index');
    copyFileSync(gitPath(git, 'index'), index);
    git.out(['add', '-A'], { env: { GIT_INDEX_FILE: index } });
    return git.out(['write-tree'], { env: { GIT_INDEX_FILE: index } }).trim();
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** Files holding conflict markers that neither side wrote. */
function stillMarked(git, { ours, theirs, result }) {
  const offTheirs = new Set(changedPaths(git, theirs, result));
  const files = changedPaths(git, ours, result).filter((file) => offTheirs.has(file));
  const texts = git.blobs(files.flatMap((file) => [result, ours, theirs].map((rev) => `${rev}:${file}`)));
  const marked = texts.map((text) => /^(?:<{7}|>{7}) /m.test(text ?? ''));
  return files.filter((_, index) => marked[index * 3] && !marked[index * 3 + 1] && !marked[index * 3 + 2]);
}

function startMerge(git, args, theirs) {
  const merged = git.run(['-c', 'merge.conflictstyle=zdiff3', '-c', 'rerere.autoupdate=false', 'merge', '--no-ff', '--no-commit', args.onto]);
  if (!existsSync(gitPath(git, 'MERGE_HEAD'))) throw new Error(`git merge ${args.onto} did not start: ${(merged.stderr || merged.stdout).trim()}`);
  if (git.line('rev-parse', 'MERGE_HEAD') !== theirs) throw new Error('git merge took another commit than the plan');
}

/** Write the settled files, and take a recorded resolution (`git rerere`) that keeps both sides. */
function applyPlan(git, files) {
  for (const row of files) {
    if (row.state === 'generated' || !row.stages[2] || !row.stages[3]) continue;
    const target = path.join(git.root, row.file);
    if (row.state === 'left' && existsSync(target) && row.stages[1]) {
      const held = readFileSync(target, 'utf8');
      if (/^<{7} /m.test(held)) continue;
      Object.assign(row, settleText(git, { file: row.file, stages: row.stages, tool: null, recorded: held }));
      if (row.text === undefined) git.out(['checkout', '--conflict=zdiff3', '--', row.file]);
      else row.state = 'settled';
    }
    if (row.state !== 'settled') continue;
    writeFileSync(target, row.text);
    git.out(['add', '--', row.file]);
  }
}

/** Run the generators once nothing they read is in conflict; a file Git ignores leaves the index. */
function regenerate(git, files) {
  const groups = Map.groupBy(files.filter((row) => generatorOf(row.file).script), (row) => generatorOf(row.file).script);
  for (const [script, rows] of [...groups].sort(([left], [right]) => right.localeCompare(left))) {
    const ran = spawnSync(process.execPath, script.split(' '), { cwd: git.root, encoding: 'utf8' });
    if (ran.status !== 0) {
      for (const row of rows) Object.assign(row, { why: `${script} failed: ${(ran.stderr || ran.stdout).trim().split('\n').at(-1)}` });
      continue;
    }
    const held = new Set(unmerged(git));
    for (const row of rows) {
      if (held.has(row.file)) {
        const ignored = git.run(['check-ignore', '--no-index', '--quiet', row.file], { env: { GIT_LITERAL_PATHSPECS: '0' } }).status === 0;
        git.out(ignored ? ['rm', '--cached', '--force', '--quiet', '--', row.file] : ['add', '--', row.file]);
      }
      Object.assign(row, { state: 'settled', by: path.basename(script) });
    }
  }
}

const checkMerge = (git, { ours, theirs, result }) =>
  checkKept(git, { base: git.line('merge-base', ours, theirs), ours, theirs, result, skip: (file) => Boolean(generatorOf(file)) });

const generatorWait = ({ file, why }) => why ?? `generated: ${generatorOf(file).by ?? `node ${generatorOf(file).script}`} once the rest is settled`;

function reportLost(io, { lost, chosen }, dropped = new Map()) {
  const byFile = Map.groupBy(lost, (line) => line.file);
  for (const [file, lines] of byFile) {
    io.log(`  ${dropped.has(file) ? 'dropped' : 'LOST'}  ${file}${lines[0].gone ? ' (deleted)' : ''}: ${plural(lines.length, 'line')}`);
    if (dropped.has(file)) continue;
    for (const line of lines.slice(0, 6)) io.log(`    ${line.side} ${line.commit} "${line.subject}" line ${line.at}: ${line.text.slice(0, 160)}`);
    if (lines.length > 6) io.log(`    and ${lines.length - 6} more`);
  }
  for (const [file, lines] of Map.groupBy(chosen, (line) => line.file)) {
    const [rewritten, removed] = ['rewritten', 'removed'].map((fate) => lines.filter((line) => line.fate === fate).length);
    const parts = [rewritten && `${plural(rewritten, 'line')} worded another way`, removed && `${plural(removed, 'edit')} to a passage the other side removed`];
    io.log(`  note  ${file}: ${parts.filter(Boolean).join(', ')} (${lines[0].side} ${lines[0].commit})`);
  }
  return [...byFile.keys()].filter((file) => !dropped.has(file));
}

function runMerge(git, io, args, env) {
  if (existsSync(gitPath(git, 'MERGE_HEAD'))) throw new Error('a merge is already in progress: finish it, then run --check');
  const dirty = splitNul(git.out(['status', '--porcelain', '-z', '--untracked-files=no'])).map((entry) => entry.slice(3));
  if (!args.dryRun && dirty.length > 0) throw new Error(`uncommitted changes, commit them first: ${dirty.join(', ')}`);
  fetchRef(git, io, args.onto);
  const [ours, theirs] = [git.line('rev-parse', 'HEAD'), git.line('rev-parse', `${args.onto}^{commit}`)];
  if (git.run(['merge-base', '--is-ancestor', theirs, ours]).status === 0) {
    io.log(`${TAG} ${args.onto} is already in this branch`);
    return 0;
  }
  const base = git.line('merge-base', ours, theirs);
  const tool = findMergiraf(env);
  const incoming = theirs.startsWith(args.onto) ? theirs.slice(0, 9) : `${args.onto} (${theirs.slice(0, 9)})`;
  const { files } = planMerge(git, { ours, theirs, tool });
  if (!args.dryRun) {
    startMerge(git, args, theirs);
    applyPlan(git, files);
    if (!files.some((row) => row.state === 'left')) regenerate(git, files.filter((row) => row.state === 'generated'));
  }
  const settled = files.filter((row) => row.state === 'settled');
  const waiting = files.filter((row) => row.state === 'generated');
  const described = files.filter((row) => row.state === 'left').map((row) => describeFile(git, { base, revs: { ours, theirs }, ...row }));

  io.log(`${TAG} ${args.dryRun ? 'trial merge of' : 'merging'} ${incoming} into ${git.line('rev-parse', '--abbrev-ref', 'HEAD')}: ${plural(files.length, 'file')} in conflict, ${settled.length} settled, ${described.length + waiting.length} left`);
  for (const row of settled) io.log(`  settled  ${row.file} (${row.by})`);
  for (const row of described) io.log(`  left     ${row.file}: ${row.what}`);
  for (const row of waiting) io.log(`  waits    ${row.file}: ${generatorWait(row)}`);
  if (!tool && described.length > 0) io.log(MERGIRAF_MISSING);
  if (described.length > 0) {
    const packet = renderPacket({ title: `${incoming} into ${ours.slice(0, 9)}, merge base ${base.slice(0, 9)}`, files: described });
    const target = gitPath(git, 'conflicts-packet.md');
    writeFileSync(target, packet);
    io.log(`${TAG} both sides and their commits, ${plural(packet.split('\n').length - 1, 'line')}: ${target}`);
  }
  if (described.length + waiting.length > 0) {
    if (!args.dryRun) io.log(`${TAG} next: edit those files, git add them, pnpm conflicts:resolve -- --check, commit, pnpm checks:changed`);
    return 1;
  }
  if (args.dryRun) return 0;
  const unkept = reportLost(io, checkMerge(git, { ours, theirs, result: worktreeTree(git) }));
  io.log(`${TAG} staged, not committed; next: ${unkept.length > 0 ? 'put the lost lines back, pnpm conflicts:resolve -- --check, ' : ''}commit, then pnpm checks:changed`);
  return unkept.length > 0 ? 1 : 0;
}

/** `text` wrapped for a commit body, whose lines end by column 80. */
function wrap(text) {
  const lines = [''];
  for (const word of text.split(/\s+/)) {
    if (lines.at(-1) && `${lines.at(-1)} ${word}`.length > 78) lines.push(`  ${word}`);
    else lines[lines.length - 1] = lines.at(-1) ? `${lines.at(-1)} ${word}` : word;
  }
  return lines.join('\n');
}

function runCheck(git, io, args) {
  if (!existsSync(gitPath(git, 'MERGE_HEAD'))) throw new Error('no merge in progress to check; run it before you commit');
  const [ours, theirs] = [git.line('rev-parse', 'HEAD'), git.line('rev-parse', 'MERGE_HEAD')];
  const result = worktreeTree(git);
  const open = [...new Set([...unmerged(git), ...stillMarked(git, { ours, theirs, result })])];
  if (open.length > 0) {
    io.log(`${TAG} still in conflict (edit, then git add or git rm): ${open.join(', ')}`);
    return 1;
  }
  const found = checkMerge(git, { ours, theirs, result });
  const unkept = reportLost(io, found, args.dropped);
  for (const [file, reason] of args.dropped) {
    const lines = found.lost.filter((line) => line.file === file);
    if (lines.length === 0) throw new Error(`--dropped=${file}: nothing is lost there`);
    io.log(`${TAG} for the commit body:\n${wrap(`Dropped in ${file}: ${reason} (${plural(lines.length, 'line')} of ${[...new Set(lines.map((line) => line.commit))].join(', ')})`)}`);
  }
  if (unkept.length > 0) {
    io.log(`${TAG} ${plural(unkept.length, 'file')} lost lines a side wrote: put them back, or accept one with "--dropped=<file>:<reason>"`);
    return 1;
  }
  const unstaged = splitNul(git.out(['diff', '--name-only', '-z']));
  io.log(`${TAG} kept: ${plural(found.files, 'file')} compared with both sides${unstaged.length > 0 ? `; git add before the commit: ${unstaged.join(', ')}` : ''}`);
  return 0;
}

export function runResolve(argv, { io = console, cwd = process.cwd(), env = process.env } = {}) {
  try {
    const args = parseArgs(argv);
    if (args.help) {
      io.log(HELP);
      return 0;
    }
    const root = createGit(cwd).line('rev-parse', '--show-toplevel');
    const git = { ...createGit(root), root };
    return args.check ? runCheck(git, io, args) : runMerge(git, io, args, env);
  } catch (error) {
    io.error(`${TAG} ${error.message}`);
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = runResolve(process.argv.slice(2));
}
