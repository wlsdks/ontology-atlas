/** Waiting for a pull request's own CI: the one run it asks for, its reruns, and its verdict. */

import { ciStep, readBrokenRuns, readChecks, runInFlight, unfinishedRun } from './check-state.mjs';
import { CONFLICT_INSTRUCTION, refuseLanding } from './landing-refusals.mjs';
import { ownRunReruns } from './own-run-reruns.mjs';

/**
 * How often `pnpm pr:land <n>` reads its own pull request's CI. One GraphQL read each, none from
 * the shared REST quota; a run takes minutes, so 20 s adds about 10 s on average.
 */
const POLL_SECONDS = 20;

/** Silent reads after GitHub was asked again before the wait ends: ten minutes with no run going. */
const SILENT_READS = 30;

/**
 * Reads of an ended run with only cancelled jobs before the wait ends: five minutes, in which
 * `rerun-lost-jobs.yml`, which GitHub starts only once the run has ended, reruns a job no runner took.
 */
const CANCELLED_READS = 15;

/**
 * Run a pull request's own CI and wait for its verdict: mark a draft ready, which fires the one
 * run, then read its checks every `POLL_SECONDS`. `green` and `red` carry the last read; `stopped`
 * says why it gave up. `red` is what a run that already ended red failed on.
 */
export function awaitOwnCi({ pr, deps, args, requiredContexts, deadline, red = null }) {
  const { gh, log } = deps;
  const judgeRed = ownRunReruns({ deps, flaky: args.flaky });
  let rerunning = false;
  // What a draft already showed says nothing about the run marking it ready starts, whose aggregate
  // check replaces an older red one only at its end.
  const beforeReady = new Set((pr.isDraft ? pr.statusCheckRollup ?? [] : []).map((check) => check.detailsUrl));
  let cancelledReads = 0;
  if (red) {
    const first = judgeRed(pr, red);
    if (first.action === 'red') return { state: 'red', failed: red, pr, reran: false, why: first.why };
    rerunning = first.action === 'rerun';
    if (!rerunning) log(`PR #${pr.number}'s red run is ${first.action === 'wait' ? 'still finishing' : 'cancelled, not failed'}; waiting before judging it`);
  } else if (pr.isDraft) {
    if (!gh.markReady(pr.number)) return { state: 'stopped', reason: 'GitHub refused to mark it ready, so its CI never started' };
    log(`PR #${pr.number} was a draft; marked ready, so its own CI runs now`);
  } else log(`waiting for PR #${pr.number}'s own CI on ${pr.headRefOid.slice(0, 9)}`);
  let head = pr.headRefOid;
  let idle = 0;
  let refires = 0;
  let current = pr;
  while (deps.now() < deadline) {
    deps.waitingFor?.(rerunning ? 'rerun of an infrastructure failure' : 'CI running');
    deps.sleep(POLL_SECONDS);
    current = gh.readPr(pr.number);
    if (current.state !== 'OPEN') return { state: 'stopped', reason: `it is ${String(current.state).toLowerCase()} now`, pr: current };
    if (current.isDraft) return { state: 'stopped', reason: 'it was turned back into a draft while its CI ran', pr: current };
    // GitHub starts no run for a head that conflicts.
    if (refuseLanding(current) === CONFLICT_INSTRUCTION) return { state: 'stopped', reason: `it ${CONFLICT_INSTRUCTION}`, pr: current };
    if (current.headRefOid !== head) {
      log(`PR #${pr.number}'s head moved to ${current.headRefOid.slice(0, 9)}; waiting for that push's CI`);
      head = current.headRefOid;
      idle = 0;
      cancelledReads = 0;
    }
    const { checks, other } = readChecks({ pr: current, deps, requiredContexts, allowFailing: args.allowFailing });
    const inFlight = runInFlight(current);
    idle = checks.neverRan && !inFlight ? idle + 1 : 0;
    const step = ciStep({ checks, other, inFlight, emptyRollupObservations: idle, refires });
    if (step.action === 'refire') {
      const failed = readBrokenRuns({ pr: current, deps });
      if (failed.length > 0) return { state: 'red', failed, pr: current, reran: false, why: judgeRed(current, failed).why };
      log(`PR #${pr.number} reported no run after ${idle} reads; toggling draft to ask GitHub once`);
      gh.markDraft(pr.number);
      gh.markReady(pr.number);
      refires += 1;
      idle = 0;
    } else if (step.action === 'red') {
      if (step.failed.every((check) => beforeReady.has(check.url)) && unfinishedRun(deps, head)) continue;
      const { action, why, reran } = judgeRed(current, step.failed);
      if (action === 'rerun') rerunning = true;
      if (action === 'rerun' || action === 'wait') continue;
      if (action === 'not-run') {
        cancelledReads = unfinishedRun(deps, head) ? 0 : cancelledReads + 1;
        if (cancelledReads >= CANCELLED_READS) {
          return { state: 'stopped', reason: `its run on ${current.headRefOid.slice(0, 9)} was cancelled and nothing replaced it`, pr: current };
        }
        continue;
      }
      return { state: 'red', failed: step.failed, pr: current, reran: reran && !why, why };
    } else if (step.action === 'green') return { state: 'green', pr: current };
    else if (refires > 0 && idle >= SILENT_READS && !unfinishedRun(deps, head)) {
      return { state: 'stopped', reason: `no run reported ${checks.unrun.join(', ')}, though GitHub was asked twice`, pr: current };
    }
  }
  return { state: 'stopped', reason: `its CI gave no verdict within ${args.timeoutMinutes} minutes`, pr: current };
}
