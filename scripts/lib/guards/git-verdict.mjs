// Judges a shell command for `.claude/hooks/block-unsafe-git.sh`: skipping or switching off the hooks,
// a force push, a push to main or master, and `git reset --hard`, by the words Git would get.

import path from 'node:path';

import { THIS_CHECKOUT, branchAt, holds, isElsewhere, noteSwitch } from './repositories.mjs';
import { folderFrom, isLong, setsShort, startsOf } from './started-programs.mjs';
import { gitTextRule } from './text-rules.mjs';

/** Options before the verb that take the next word as their value. */
const BEFORE_VERB = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--config-env', '--attr-source', '--super-prefix']);
/** Where `-n` skips the hooks, and the options whose value may itself look like one. */
const SHORT_BYPASS = {
  commit: {
    valued: 'mFcCtU',
    attached: 'uS',
    long: ['--message', '--file', '--author', '--date', '--template', '--reuse-message', '--reedit-message', '--fixup', '--squash', '--trailer', '--cleanup', '--pathspec-from-file'],
  },
  am: {},
};
const PROTECTED = ['main', 'master'].flatMap((name) => [name, `heads/${name}`, `refs/heads/${name}`]);
const PUSH_VALUES = ['-o', '--push-option', '--repo', '--receive-pack', '--exec', '--recurse-submodules'];
/** The verbs that make a commit or send one, so a hook would have checked it. A checkout without hooks stays allowed. */
const CHECKED_VERBS = new Set(['commit', 'merge', 'pull', 'push', 'am', 'cherry-pick', 'revert', 'rebase']);
/** Where `scripts/prepare-worktree.mjs` points Git, so setting it again switches the hooks on. */
const OUR_HOOKS = '.githooks';

const REASONS = {
  bypass: '`--no-verify` bypasses git hooks. A gate you can bypass is not a gate — if a hook blocks you, fix what it blocks.',
  'short-bypass': '`-n` is shorthand for `--no-verify` in `git commit`. For a push that only shows what it would do, write `--dry-run`.',
  'hooks-off': "This leaves out this repository's Git hooks, as `--no-verify` does. If a hook blocks you, fix what it blocks; `git config core.hooksPath .githooks` switches them on. In a scratch repository, create it in one call and name its full path in the next.",
  renamed: "This gives Git a command of its own, or settings from a file, for this one line, so the line does not say what it runs. Write the Git command itself.",
  force: "A force push deletes other people's commits. Run it only when the user explicitly asked, and never on main.",
  main: 'This pushes straight to main/master. This repository always goes through a pull request — create a branch and open a PR.',
  'on-main': 'This checkout is on main/master, so this pushes straight to it. This repository always goes through a pull request — `git switch -c <branch>`, push that and open a PR.',
  reset: '`git reset --hard` irreversibly discards uncommitted work. Run it only when the user explicitly asked.',
};

/** Whether a refspec updates or deletes a protected branch on the remote. A lone `:` is every branch both sides have. */
function reachesMain(refspec) {
  const target = refspec.replace(/^\+/, '').split(':').at(-1);
  if (refspec.replace(/^\+/, '') === ':') return true;
  const [start, end, ...more] = target.split('*');
  if (end === undefined) return PROTECTED.includes(target);
  // Git takes one star; several cost a guard its time.
  return more.length > 0 || PROTECTED.some((name) => name.length >= start.length + end.length && name.startsWith(start) && name.endsWith(end));
}

/** A Git start taken apart: its verb and what follows, the settings given before it as `[key, value]`, and the folders it could work in. */
function taken({ args, folder, values }) {
  const settings = [...values].flatMap(([name, value]) => (/^GIT_CONFIG_KEY_\d+$/.test(name) ? [[value ?? '', null]] : []));
  // Another Git folder is not looked into, so then there are no folders to judge.
  let folders = values.has('GIT_DIR') || values.has('GIT_WORK_TREE') ? [] : [folder];
  let at = 0;
  while (args[at]?.startsWith('-')) {
    const [option, attached] = args[at].split(/=(.*)/s);
    const value = (BEFORE_VERB.has(args[at]) ? args[at + 1] : attached) ?? '';
    if (option === '-C' && /[$`]/.test(value)) folders = [...folders, null];
    else if (option === '-C') folders = path.isAbsolute(value) ? [value] : folders.map((from) => folderFrom(from, value));
    else if (option === '-c' || option === '--config-env') settings.push(value.split(/=(.*)/s));
    else if (option === '--git-dir' || option === '--work-tree') folders = [];
    at += BEFORE_VERB.has(args[at]) ? 2 : 1;
  }
  const [verb, ...rest] = args.slice(at);
  const end = rest.indexOf('--');
  return { verb, rest, options: end === -1 ? rest : rest.slice(0, end), settings, folders: folders.map((one) => one ?? THIS_CHECKOUT), values };
}

/** Whether a Git start gets a setting whose name matches, for itself alone. */
const isGiven = ({ settings, values }, name, ours = null) =>
  settings.some(([key, value]) => name.test(key) && (ours === null || value !== ours))
  || (values.get('GIT_CONFIG_PARAMETERS') ?? '').split(/['\s]/).some((word) => name.test(word.split('=')[0]));

/** Whether a Git start leaves out the hooks through their setting: for itself, or for every later command. */
function leavesOutHooks(start) {
  const { verb, rest, options } = start;
  if (CHECKED_VERBS.has(verb)) return isGiven(start, /^core\.hookspath$/i, OUR_HOOKS);
  if (verb !== 'config') return false;
  const named = rest.filter((word) => !word.startsWith('-'));
  if (options.some((option) => /^--(?:remove|rename)-section$/.test(option)) || /^(?:remove|rename)-section$/.test(named[0] ?? '')) return named.includes('core');
  const key = named.findIndex((word) => /^core\.hookspath$/i.test(word));
  if (key === -1 || options.some((option) => option.startsWith('--get'))) return false;
  const removes = named[0] === 'unset' || options.some((option) => isLong(option, '--unset-all', '--un'.length));
  return removes || (named.length > key + 1 && named[key + 1] !== OUR_HOOKS);
}

/** Whether a push names no branch of its own, so it sends the one checked out. */
function sendsCurrent({ rest, options }) {
  if (options.some((option) => isLong(option, '--dry-run', '--dr'.length))) return false;
  const [, ...refspecs] = rest.filter((word, at) => !word.startsWith('-') && !PUSH_VALUES.includes(rest[at - 1]));
  return refspecs.length === 0 ? !options.includes('--tags') : refspecs.some((refspec) => refspec === 'HEAD' || refspec === '@');
}

/** The branch a command leaves checked out, `{ folders, branch }`, or null when it switches none. An unknown branch is null. */
function switchedBy({ name, ...start }) {
  if (name === 'gh') return start.args.includes('checkout') ? { folders: [start.folder ?? THIS_CHECKOUT], branch: null } : null;
  const { verb, rest, options, folders } = taken(start);
  const named = options.filter((word) => !word.startsWith('-'));
  if (verb === 'branch') return options.some((option) => /^(?:-[mM]|--move)$/.test(option)) ? { folders, branch: named.at(-1) ?? null } : null;
  if (verb === 'rebase') return named.length > 1 ? { folders, branch: named.at(-1) } : null;
  if (verb !== 'switch' && (verb !== 'checkout' || rest.includes('--'))) return null;
  const creates = options.findIndex((option) => /^(?:-[bBcC]|--create|--force-create|--orphan)$/.test(option));
  if (creates !== -1) return { folders, branch: options[creates + 1] ?? null };
  if (verb === 'switch') return { folders, branch: named[0] ?? null };
  return named.length === 1 ? { folders: folders.filter((folder) => !holds(folder, named[0])), branch: named[0] } : null;
}

function broken(start, switched) {
  const { verb, rest, options, folders } = start;
  if (options.some((option) => isLong(option, '--no-verify', '--no-ver'.length))) return 'bypass';
  if (verb in SHORT_BYPASS && setsShort(options, 'n', SHORT_BYPASS[verb])) return 'short-bypass';
  const namesFile = verb === 'config' && options.some((option) => /^(?:-f|--file)/.test(option));
  if (leavesOutHooks(start) && (namesFile || folders.length === 0 || !folders.every(isElsewhere))) return 'hooks-off';
  if (isGiven(start, /^(?:alias|include|includeif)\./i)) return 'renamed';
  if (verb === 'reset' && options.some((option) => isLong(option, '--hard', '--h'.length))) return 'reset';
  if (verb !== 'push') return null;
  const refspecs = rest.filter((word) => !word.startsWith('-'));
  const forced = options.some((option) => option === '--force' || option.startsWith('--force-w') || isLong(option, '--mirror', '--m'.length))
    || setsShort(options, 'f', { valued: 'o' })
    || refspecs.some((refspec) => refspec.startsWith('+'));
  if (forced) return 'force';
  const everyBranch = options.some((option) => isLong(option, '--all', '--al'.length) || isLong(option, '--branches', '--b'.length));
  if (everyBranch || refspecs.some(reachesMain)) return 'main';
  return sendsCurrent(start) && folders.some((folder) => PROTECTED.includes(branchAt(folder, switched))) ? 'on-main' : null;
}

/** Why this command, run in `folder`, may not run, or null. */
export function refusal(command, { folder = null } = {}) {
  let rule = gitTextRule(command);
  const switched = new Map();
  for (const start of rule ? [] : startsOf(command, new Set(['git', 'gh']), { folder })) {
    if (start.name === 'git') rule ??= broken(taken(start), switched);
    const change = switchedBy(start);
    // A switch in one of several folders says nothing certain about any of them.
    if (change?.folders.length === 1) noteSwitch(switched, change.folders[0], change.branch);
  }
  return rule ? REASONS[rule] : null;
}

export const guard = { name: 'git safety guard', hook: 'block-unsafe-git.sh', basis: 'AGENTS.md, "Documentation, merging, and instruction integrity", and .claude/rules/git.md, "Do not"' };
