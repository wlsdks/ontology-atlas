#!/usr/bin/env node
/**
 * `pnpm pr:land <n>` is the only way a pull request reaches `main`. Checks that take seconds run
 * here before CI is spent; then a draft is marked ready, its one run is awaited, and red goes back
 * to its author. Green merges: at once when its head contains `main`, and otherwise when it merges
 * cleanly and the contracts and the tests reaching both sides pass on the trial merge here. Nothing
 * waits for another pull request. While `main` itself is red, only its repair merges.
 */

import { pathToFileURL } from 'node:url';

import { mainCopyIfStale } from '../lib/landing/run-main-copy.mjs';
import { mainWorktree } from './bundle-branches.mjs';
import { ownVerdict, readChecks } from '../lib/landing/pr-land/check-state.mjs';
import { refusedByFastChecks } from '../lib/landing/pr-land/fast-checks.mjs';
import { parseArgs } from '../lib/landing/pr-land/land-args.mjs';
import { defaultDeps } from '../lib/landing/pr-land/landing-deps.mjs';
import { withLandingLog } from '../lib/landing/pr-land/landing-log.mjs';
import { missingChangeRecord, readProtection, refuseLanding } from '../lib/landing/pr-land/landing-refusals.mjs';
import { mainHealthWarnings } from '../lib/landing/pr-land/main-health.mjs';
import { mergeGreen } from '../lib/landing/pr-land/merge-green.mjs';
import { awaitOwnCi } from '../lib/landing/pr-land/own-ci.mjs';

/** A red own run goes back to its author with the contexts and the ways forward. */
function reportOwnRed({ number, failed, deps, reran, why }) {
  const after = reran ? ', again after one rerun of the failed jobs' : why ? ` and was not rerun (${why})` : '';
  deps.error(`PR #${number} is red on its own CI${after}:`);
  for (const check of failed) deps.error(`  ${check.name} ${check.conclusion ?? ''} ${check.url ?? ''}`.trimEnd());
  deps.error('  Fix it and push: the pull request is ready now, so the push runs CI again. Then');
  deps.error(`  \`pnpm pr:land ${number}\` again. A context known to flake: add \`--flaky=<context>\`, and`);
  deps.error('  its failed jobs run once more.');
}

/** The merged pull request, or `null`. A push or a check that changes before the merge starts over with its run. */
function landOne({ args, deps }) {
  const { number } = args;
  let pr = deps.gh.readPr(number);
  if (pr?.state === 'MERGED') {
    deps.log(`PR #${number} is already merged: ${pr.url}`);
    return pr;
  }
  const refusal = refuseLanding(pr) ?? missingChangeRecord(pr, () => deps.gh.readChangedFiles(number));
  if (refusal) {
    deps.error(`PR #${number} ${refusal}`);
    return null;
  }
  const requiredContexts = readProtection(deps);
  if (!requiredContexts) return null;
  deps.log(`PR #${number} ${pr.title}`);
  for (const warning of mainHealthWarnings(deps)) deps.error(`warning: ${warning}`);
  const deadline = deps.now() + args.timeoutMinutes * 60_000;

  for (;;) {
    const own = ownVerdict({ ...readChecks({ pr, deps, requiredContexts, allowFailing: args.allowFailing }), isDraft: pr.isDraft });
    if (own.state !== 'green') {
      if (pr.isDraft && refusedByFastChecks({ pr, deps, args })) return null;
      const run = awaitOwnCi({ pr, deps, args, requiredContexts, deadline, red: own.state === 'red' ? own.failed : null });
      if (run.state === 'red') {
        reportOwnRed({ number, deps, ...run });
        return null;
      }
      if (run.state === 'stopped') {
        deps.error(`PR #${number} stopped waiting for its own CI: ${run.reason}`);
        return null;
      }
      pr = run.pr;
    }
    const merge = mergeGreen({ pr, deps, args, requiredContexts });
    if (merge.state === 'merged') return pr;
    if (merge.state === 'refused') return null;
    pr = merge.pr;
  }
}

/** Early CI: the author is done, so the one run starts now and is ready, or nearly, at landing. */
function startOwnCi({ args, deps }) {
  const pr = deps.gh.readPr(args.number);
  if (!pr.isDraft) {
    deps.log(`PR #${args.number} is already ready; CI has been asked for`);
    return 0;
  }
  if (refusedByFastChecks({ pr, deps, args })) return 1;
  if (!deps.gh.markReady(args.number)) {
    deps.error(`GitHub refused to mark PR #${args.number} ready, so its CI never started`);
    return 1;
  }
  deps.log(`PR #${args.number} is ready: one CI run is now firing, and every later push runs it again. \`pnpm pr:land ${args.number}\` waits for it and merges it.`);
  return 0;
}

export function runPrLand(argv, io = console, makeDeps = defaultDeps) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (error) {
    io.error(`[pr-land] ${error.message}`);
    return 2;
  }
  const deps = makeDeps(io);
  if (args.ci) return startOwnCi({ args, deps });
  const log = withLandingLog(deps, args.number);
  const merged = landOne({ args, deps: log.deps });
  if (merged) deps.clearLanded(merged.headRefName);
  log.finish(merged ? 'merged' : 'not merged');
  return merged ? 0 : 1;
}

if (import.meta.main) {
  // Every landing follows main's rules: main's copy of this program runs when this checkout's differs.
  const copy = mainCopyIfStale({ entry: 'scripts/landing/pr-land.mjs' });
  const program = copy ? await import(pathToFileURL(copy.script).href) : { runPrLand };
  // The landing clears the worktree it was started from; the main checkout stays.
  process.chdir(mainWorktree(copy?.cwd ?? process.cwd()));
  try {
    process.exitCode = program.runPrLand(process.argv.slice(2));
  } finally {
    copy?.cleanup();
  }
}
