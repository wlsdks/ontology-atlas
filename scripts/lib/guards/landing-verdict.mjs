// Judges a shell command for `.claude/hooks/block-manual-landing.sh`: a merge, a branch update or a
// ready pull request made by hand, by the words `gh` would get.

import { startsOf } from './started-programs.mjs';
import { landingTextRule } from './text-rules.mjs';

const REASONS = {
  merge: '`gh pr merge` asks neither whether main is red nor whether the change still passes together with it. Run `pnpm pr:land <number>` instead: it waits for the pull request\'s own run, runs the tests it shares with main, merges, deletes the branch and prunes.',
  'update-branch': '`gh pr update-branch` by hand buys a CI round every time. `pnpm pr:land <number>` merges a green branch behind main without one: it tests the trial merge here.',
  create: "`gh pr create` without `--draft` fires CI immediately on a branch that is not yet what will be merged. Open it with `gh pr create --draft`, then `pnpm pr:land <number>`: that runs the quick checks here and marks it ready, so CI runs once.",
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
