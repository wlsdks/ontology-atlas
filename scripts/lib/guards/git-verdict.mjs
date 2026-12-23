// Judges a shell command for `.claude/hooks/block-unsafe-git.sh`: skipping the hooks, a force push, a
// push to main or master, and `git reset --hard`, by the words Git would get.

import { isLong, setsShort, startsOf } from './started-programs.mjs';
import { gitTextRule } from './text-rules.mjs';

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

const REASONS = {
  bypass: '`--no-verify` bypasses git hooks. A gate you can bypass is not a gate — if a hook blocks you, fix what it blocks.',
  'short-bypass': '`-n` is shorthand for `--no-verify` in `git commit`. For a push that only shows what it would do, write `--dry-run`.',
  force: "A force push deletes other people's commits. Run it only when the user explicitly asked, and never on main.",
  main: 'This pushes straight to main/master. This repository always goes through a pull request — create a branch and open a PR.',
  reset: '`git reset --hard` irreversibly discards uncommitted work. Run it only when the user explicitly asked.',
};

/** Whether a refspec updates or deletes a protected branch on the remote. A lone `:` is every branch both sides have. */
function reachesMain(refspec) {
  const target = refspec.replace(/^\+/, '').split(':').at(-1);
  if (refspec.replace(/^\+/, '') === ':') return true;
  if (!target.includes('*')) return PROTECTED.includes(target);
  const glob = new RegExp(`^${target.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);
  return PROTECTED.some((name) => glob.test(name));
}

function broken({ args }) {
  let at = 0;
  while (args[at]?.startsWith('-')) at += BEFORE_VERB.has(args[at]) ? 2 : 1;
  const [verb, ...rest] = args.slice(at);
  const end = rest.indexOf('--');
  const options = end === -1 ? rest : rest.slice(0, end);
  if (options.some((option) => isLong(option, '--no-verify', '--no-ver'.length))) return 'bypass';
  if (verb in SHORT_BYPASS && setsShort(options, 'n', SHORT_BYPASS[verb])) return 'short-bypass';
  if (verb === 'reset' && options.some((option) => isLong(option, '--hard', '--h'.length))) return 'reset';
  if (verb !== 'push') return null;
  const refspecs = rest.filter((word) => !word.startsWith('-'));
  const forced = options.some((option) => option === '--force' || option.startsWith('--force-w') || isLong(option, '--mirror', '--m'.length))
    || setsShort(options, 'f', { valued: 'o' })
    || refspecs.some((refspec) => refspec.startsWith('+'));
  if (forced) return 'force';
  const everyBranch = options.some((option) => isLong(option, '--all', '--al'.length) || isLong(option, '--branches', '--b'.length));
  return everyBranch || refspecs.some(reachesMain) ? 'main' : null;
}

/** Why this command may not run, or null. */
export function refusal(command) {
  const rule = gitTextRule(command) ?? startsOf(command, new Set(['git'])).map(broken).find(Boolean);
  return rule ? REASONS[rule] : null;
}

export const guard = { name: 'git safety guard', hook: 'block-unsafe-git.sh', basis: 'AGENTS.md, "Documentation, merging, and instruction integrity", and .claude/rules/git.md, "Do not"' };
