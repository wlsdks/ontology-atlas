#!/usr/bin/env node
/**
 * `pnpm integration:<step>`: one integration branch carries parallel slices to `main` (`/integrate`).
 * `start` pushes `integration/<topic>-<date>` from `origin/main` in its own installed worktree;
 * `add` merges one slice with `--no-ff` and runs its light slice checks on the merged tree; `pr`
 * merges `origin/main`, runs every check once, the slow ones no slice ran included, pushes and
 * opens one draft; `prune` deletes only what `main`'s history contains.
 * Every step merges; none squashes, rebases or cherry-picks, so each slice commit reaches `main`.
 */

import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { applyPrune, githubPulls, headLanded, makeGit, parseWorktrees, prunePlan } from './bundle-branches.mjs';

export const PREFIX = 'integration/';
const BASE = 'origin/main';
/**
 * How many slices one integration branch may carry. Of the 300 merges to 2026-12-24, a branch of two to
 * four slices changed 15 files at the median and reached main 0.9 hours after its first commit; one
 * of five to ten changed 163 and took 4.3 hours, and 45 of the 50 merges over 100 files were joined.
 */
export const MAX_SLICES = 4;
const TOPIC = /^[a-z0-9][a-z0-9-]*$/;

/** Opens the line of a merge commit that says why its slice joined a full branch. */
const OVER = 'Joined past the slice limit: ';

/** The lanes the lead runs once on the merged tree, after `checks:changed` on every path it changed. */
export const REPO_WIDE_LANES = ['pnpm knip', 'pnpm typecheck'];

/** A fresh worktree has no `node_modules` and no generated message types; both come from the store. */
export const WORKTREE_SETUP = ['pnpm install --frozen-lockfile --offline', 'pnpm messages:build'];

const INSTALL_INPUTS = new Set(['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml']);

/**
 * The install a merge needs before any check: a merged lockfile leaves `node_modules` on the old
 * versions, so checks would judge the new code against packages it no longer uses.
 */
export function installAfterMerge(paths) {
  return paths.some((path) => INSTALL_INPUTS.has(path)) ? WORKTREE_SETUP[0] : null;
}

export function integrationBranch(topic, now = new Date()) {
  if (!TOPIC.test(topic ?? '')) throw new Error('name the topic in lowercase words joined by hyphens, such as library-sources');
  const pad = (n) => String(n).padStart(2, '0');
  return `${PREFIX}${topic}-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function mainCheckout(git) {
  return parseWorktrees(git.out('worktree', 'list', '--porcelain'))[0].path;
}

function currentIntegration(git) {
  const branch = git.out('branch', '--show-current');
  if (!branch.startsWith(PREFIX)) throw new Error(`run this in the integration worktree; ${branch || 'a detached HEAD'} is not an ${PREFIX} branch`);
  return branch;
}

function requireClean(git) {
  if (git.out('status', '--porcelain', '--untracked-files=no') !== '') {
    throw new Error('the integration worktree has uncommitted changes; commit or finish the merge first');
  }
}

function lines(text) {
  return text.split('\n').filter(Boolean);
}

function shellQuote(text) {
  return `'${text.replace(/'/g, `'\\''`)}'`;
}

/**
 * `checks:changed` over every changed path. A deleted one goes as `--deleted`, so no linter opens it
 * while the checks it selects still run.
 */
function checksChangedCommand(cwd, paths, extra) {
  const words = paths.map((path) => shellQuote(existsSync(resolve(cwd, path)) ? path : `--deleted=${path}`));
  return words.length === 0 ? null : `pnpm checks:changed -- --run${extra} ${words.join(' ')}`;
}

/** `--no-renames` keeps a renamed file's old path, whose rules must be selected too. */
function changedPaths(git, range) {
  return lines(git.out('-c', 'core.quotePath=false', 'diff', '--name-only', '--no-renames', ...range));
}

/**
 * Creates the integration branch from `origin/main` in `.claude/worktrees/integration-<topic>`,
 * pushes it and installs the worktree so the first slice's checks can run there.
 */
export function start(git, topic, { now = new Date(), exec = run } = {}) {
  const branch = integrationBranch(topic, now);
  git.out('fetch', '--quiet', 'origin', 'main');
  const path = join(mainCheckout(git), '.claude', 'worktrees', `integration-${topic}`);
  git.out('worktree', 'add', '-q', '-b', branch, path, BASE);
  makeGit(path).out('push', '--quiet', '-u', 'origin', branch);
  for (const command of WORKTREE_SETUP) {
    if (exec(command, path) !== 0) throw new Error(`${command} failed in ${path}; run it there by hand before integration:add`);
  }
  return { branch, path };
}

/** The first-parent merge commit on HEAD whose second parent is `head`, or null. */
function mergeOf(git, head) {
  const merges = lines(git.out('rev-list', '--first-parent', '--merges', '--parents', 'HEAD'));
  return merges.map((line) => line.split(' ')).find((ids) => ids.length === 3 && ids[2] === head)?.[0] ?? null;
}

/**
 * Merges `branch` into the checked-out integration branch with `--no-ff`, so the slice keeps its own
 * commits behind one merge commit. A conflict stops with the merge in progress and its files listed.
 * Running `add` again for a merged slice, after a resolution or a fix commit, re-checks every path
 * changed since the merge's first parent. A slice past `MAX_SLICES` is refused unless `over` says why
 * it cannot land apart; the reason stays in its merge commit and reaches the pull request.
 */
export function add(git, branch, { over = '' } = {}) {
  currentIntegration(git);
  const head = git.out('rev-parse', '--verify', `${branch}^{commit}`);
  if (git.try('merge-base', '--is-ancestor', head, 'HEAD').status !== 0) {
    requireClean(git);
    const held = components(git, 'HEAD', BASE).filter((item) => item.branch).length;
    if (held >= MAX_SLICES && !over) return { state: 'full', head, held };
    const reason = held >= MAX_SLICES ? ['-m', `${OVER}${over}`] : [];
    const merged = git.try('merge', '--no-ff', '--no-edit', head, '-m', `Merge branch '${branch}' into ${git.out('branch', '--show-current')}`, ...reason);
    if (merged.status !== 0) {
      const conflicts = lines(git.out('diff', '--name-only', '--diff-filter=U'));
      if (conflicts.length > 0) return { state: 'conflict', head, conflicts };
      git.try('merge', '--abort');
      throw new Error(`git merge ${branch} failed and was aborted: ${merged.stderr || merged.stdout}`);
    }
  }
  const merge = mergeOf(git, head);
  if (!merge) return { state: 'already', head };
  const paths = changedPaths(git, [`${merge}^1`, 'HEAD']);
  return { state: 'merged', head, merge, paths };
}

/**
 * The slices merged into `ref` and not into `exclude`, oldest first, from its first-parent merge
 * commits. A merge whose second parent `exclude` already holds is the `origin/main` merge: it
 * names no component but its conflicts are listed.
 */
export function components(git, ref, exclude) {
  const merges = lines(git.out('log', '--first-parent', '--merges', '--reverse', '--format=%H %P%x09%s', ref, `^${exclude}`));
  return merges.map((line) => {
    const [ids, subject = ''] = line.split('\t');
    const [merge, first, second] = ids.split(' ');
    const fromMain = git.try('merge-base', '--is-ancestor', second, exclude).status === 0;
    const named = /^Merge (?:branch|remote-tracking branch) '([^']+)'/.exec(subject)?.[1] ?? null;
    const trial = git.try('merge-tree', '--write-tree', '--name-only', '--no-messages', first, second);
    const conflicts = trial.status === 0 ? [] : lines(trial.stdout).slice(1);
    const over = lines(git.out('log', '-1', '--format=%b', merge)).find((line) => line.startsWith(OVER))?.slice(OVER.length) ?? '';
    return { merge, head: second, branch: fromMain ? null : named, from: named ?? second.slice(0, 9), conflicts, over };
  });
}

export function prBody({ items, lanes, notes = '' }) {
  const conflicted = items.filter((item) => item.conflicts.length > 0);
  return [
    '## Summary',
    '',
    ...(notes.trim() ? [notes.trim(), ''] : []),
    '### Components',
    '',
    ...items.filter((item) => item.branch).map((item) => `- \`${item.branch}\` @ ${item.head.slice(0, 9)}, merged with \`--no-ff\` in ${item.merge.slice(0, 9)}${item.over ? `; past the slice limit: ${item.over}` : ''}`),
    '',
    '### Conflicts',
    '',
    ...(conflicted.length === 0
      ? ['None: every merge was clean.']
      : conflicted.flatMap((item) => item.conflicts.map((file) => `- \`${file}\`: conflicted when \`${item.from}\` merged; resolved in ${item.merge.slice(0, 9)}`))),
    '',
    '## Test plan',
    '',
    ...lanes.map((lane) => `- \`${lane}\` passed on the integration tree`),
    '',
  ].join('\n');
}

/** The integration branch and every component that `main`'s history contains, or why not yet. */
export function prunePlanFor(git, integration, { base = BASE, currentPath = mainCheckout(git) } = {}) {
  const local = git.try('rev-parse', '--verify', '--quiet', `refs/heads/${integration}`).status === 0;
  const ref = local ? `refs/heads/${integration}` : `refs/remotes/origin/${integration}`;
  if (git.try('rev-parse', '--verify', '--quiet', ref).status !== 0) throw new Error(`no branch ${integration} here or on origin`);
  const landed = headLanded(git, base, ref);
  if (landed.keep) return { refused: `${integration} is ${landed.keep}; run pnpm pr:land on its pull request first` };
  const exclude = landed.landedAt ? `${landed.landedAt}^1` : base;
  const names = components(git, ref, exclude).map((item) => item.branch).filter(Boolean);
  return { actions: prunePlan(git, base, [integration, ...new Set(names)], { currentPath }) };
}

function run(command, cwd) {
  return spawnSync(command, { cwd, shell: true, stdio: 'inherit' }).status ?? 1;
}

function argValue(args, name) {
  const hit = args.find((arg) => arg.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : null;
}

export function runIntegration(argv, { cwd = process.cwd(), io = console, exec = run, pulls = githubPulls } = {}) {
  const [step, ...args] = argv.filter((arg) => arg !== '--');
  const git = makeGit(cwd);
  if (step === 'start') {
    const { branch, path } = start(git, args[0]);
    io.log(`${branch} pushed from ${BASE}; its worktree is ${path}\nnext: one brief per slice with pnpm brief:new, then pnpm integration:add <branch> there as each returns`);
    return 0;
  }
  if (step === 'add') {
    if (!args[0] || args[0].startsWith('--')) throw new Error('usage: pnpm integration:add <slice branch> [--over="<why it cannot land apart>"]');
    const result = add(git, args[0], { over: (argValue(args, 'over') ?? '').trim() });
    if (result.state === 'full') {
      io.log(`this integration branch holds ${result.held} slices, the most that merge quickly. Land it now (pnpm integration:pr, pnpm pr:land), then land ${args[0]} by itself or start the next integration branch. Only a slice that cannot work apart may join: --over="<why>"`);
      return 1;
    }
    if (result.state === 'already') {
      io.log(`${args[0]} @ ${result.head.slice(0, 9)} is already in this integration branch`);
      return 0;
    }
    if (result.state === 'conflict') {
      io.log(`conflict merging ${args[0]}; resolve each by intent (never --ours/--theirs wholesale), git add, git commit --no-edit, then run pnpm integration:add ${args[0]} again:`);
      for (const file of result.conflicts) io.log(`  ${file}`);
      return 1;
    }
    io.log(`merged ${args[0]} @ ${result.head.slice(0, 9)} with --no-ff in ${result.merge.slice(0, 9)}; running its light slice checks (integration:pr runs the slow ones once)`);
    const install = installAfterMerge(result.paths);
    if (install && exec(install, cwd) !== 0) {
      io.log(`${install} failed on the merged tree; fix it, then run pnpm integration:add ${args[0]} again`);
      return 1;
    }
    const checks = checksChangedCommand(cwd, result.paths, ' --slice --keep-going');
    if (checks && exec(checks, cwd) !== 0) {
      io.log(`slice checks failed on the merged tree; fix it here, commit, and run pnpm integration:add ${args[0]} again`);
      return 1;
    }
    io.log('kept local; pnpm integration:pr pushes once at the end');
    return 0;
  }
  if (step === 'pr') {
    const title = argValue(args, 'title');
    if (!title) throw new Error('usage: pnpm integration:pr -- --title="<type>: <what it does>" [--notes=<file>]');
    const branch = currentIntegration(git);
    requireClean(git);
    git.out('fetch', '--quiet', 'origin', 'main');
    if (git.try('merge-base', '--is-ancestor', BASE, 'HEAD').status !== 0) {
      const merged = git.try('merge', '--no-ff', '--no-edit', BASE);
      if (merged.status !== 0) {
        io.log(`conflict merging ${BASE}; resolve, git commit --no-edit, then run pnpm integration:pr again:`);
        for (const file of lines(git.out('diff', '--name-only', '--diff-filter=U'))) io.log(`  ${file}`);
        return 1;
      }
      const install = installAfterMerge(changedPaths(git, ['HEAD^1', 'HEAD']));
      if (install && exec(install, cwd) !== 0) {
        io.log(`${install} failed after merging ${BASE}; fix it, then run pnpm integration:pr again`);
        return 1;
      }
    }
    const changed = changedPaths(git, [`${BASE}...HEAD`]);
    // One run reports every failure, and a lane the plan already holds runs once, not twice.
    const lanes = REPO_WIDE_LANES.map((lane) => shellQuote(`--also=${lane}`)).join(' ');
    const checks = checksChangedCommand(cwd, changed, ` --keep-going ${lanes}`);
    const failed = [];
    for (const lane of checks ? [checks] : REPO_WIDE_LANES) {
      io.log(`\n[integration] ${lane}`);
      if (exec(lane, cwd) !== 0) failed.push(lane);
    }
    if (failed.length > 0) {
      io.log(`[integration] failed: ${failed.join('; ')}. Fix them on this branch, commit, and run pnpm integration:pr again; steps that passed on the same inputs are skipped.`);
      return 1;
    }
    git.out('push', '--quiet', 'origin', 'HEAD');
    const notesFile = argValue(args, 'notes');
    const body = prBody({ items: components(git, 'HEAD', BASE), lanes: ['pnpm checks:changed -- --run <every changed path>', ...REPO_WIDE_LANES], notes: notesFile ? readFileSync(notesFile, 'utf8') : '' });
    const dir = mkdtempSync(join(tmpdir(), 'integration-pr-'));
    try {
      const file = join(dir, 'body.md');
      writeFileSync(file, body);
      const open = JSON.parse(spawnSync('gh', ['pr', 'list', '--head', branch, '--state', 'open', '--json', 'number'], { cwd, encoding: 'utf8' }).stdout || '[]');
      const command = open[0]
        ? `gh pr edit ${open[0].number} --title ${shellQuote(title)} --body-file ${shellQuote(file)}`
        : `gh pr create --draft --base main --head ${shellQuote(branch)} --title ${shellQuote(title)} --body-file ${shellQuote(file)}`;
      if (exec(command, cwd) !== 0) return 1;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    io.log(`next: pnpm pr:land <number>, the one CI run; then pnpm integration:prune -- ${branch} --apply`);
    return 0;
  }
  if (step === 'prune') {
    const integration = args.find((arg) => !arg.startsWith('--')) ?? currentIntegration(git);
    const apply = args.includes('--apply');
    const root = makeGit(mainCheckout(git));
    root.out('fetch', '--quiet', '--prune', 'origin');
    const plan = prunePlanFor(root, integration);
    if (plan.refused) {
      io.log(plan.refused);
      return 1;
    }
    applyPrune(root, plan.actions, { apply, base: BASE, io, pulls });
    const kept = plan.actions.filter((action) => action.keep);
    if (kept.length > 0) io.log(`\n${kept.length} branch(es) kept: main's history does not hold them as they are; report each, never delete by hand`);
    return kept.length > 0 ? 1 : 0;
  }
  throw new Error('usage: integration.mjs start <topic> | add <branch> [--over=<why>] | pr --title=<title> [--notes=<file>] | prune [<integration branch>] [--apply]');
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = runIntegration(process.argv.slice(2));
  } catch (error) {
    console.error(`[integration] ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 2;
  }
}
