// Judges a shell command for `.claude/hooks/block-manual-landing.sh`: a merge, a branch update or a
// ready pull request made by hand, by the words `gh` would get.

import { startsOf } from './started-programs.mjs';
import { landingTextRule } from './text-rules.mjs';

const REASONS = {
  merge: '`gh pr merge` does not wait for a merge already in flight, so two merges share one window and both pay another CI round. Run `pnpm pr:land <number>` instead: it takes the shared merge lock, waits for the merge ahead and the required checks, merges, deletes the branch and prunes.',
  'update-branch': '`gh pr update-branch` by hand buys a CI round every time. `pnpm pr:land <number>` pours main into the branch itself, once, while the pull request is still a draft and a push costs nothing.',
  create: "`gh pr create` without `--draft` fires CI immediately on a branch that is not yet what will be merged. Open it with `gh pr create --draft`, then `pnpm pr:land <number>`: that merges today's main in, runs the local lanes, and marks it ready, so the one CI run measures exactly the tree that lands.",
};

function broken({ args }) {
  const named = args.filter((arg, at) => !arg.startsWith('-') && !['-R', '--repo'].includes(args[at - 1]));
  if (named[0] === 'api') {
    // The REST endpoint is the same act by another spelling.
    return args.map((arg) => /pulls\/[^/\s]+\/(merge|update-branch)(?:$|[/?])/.exec(arg)?.[1]).find(Boolean) ?? null;
  }
  if (named[0] !== 'pr') return null;
  if (named[1] === 'merge' || named[1] === 'update-branch') return named[1];
  if (named[1] !== 'create' && named[1] !== 'new') return null;
  const draft = args.filter((arg) => /^(?:--draft|-d)(?:=|$)/.test(arg)).at(-1);
  return /^(?:--draft|-d)(?:=(?:1|t|true))?$/i.test(draft ?? '') ? null : 'create';
}

/** Why this command may not run, or null. */
export function refusal(command) {
  const rule = landingTextRule(command) ?? startsOf(command, new Set(['gh'])).map(broken).find(Boolean);
  return rule ? REASONS[rule] : null;
}

export const guard = { name: 'merge guard', hook: 'block-manual-landing.sh', basis: '.claude/rules/git.md, section "Merging a pull request"' };
