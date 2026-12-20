/** Merging a pull request directly: the fast-path check, its short lock, and waiting on its own CI. */

import { buildImpactPlan, packageScriptChange } from '../../../ci/classify-change.mjs';
import {
  EMPTY_BEFORE_REFIRE,
  describeFastPath,
  fastPathEligibility,
  needsSharedTests,
  rootInputs,
  runIdsFromChecks,
  trainCiStep,
} from '../landing-train.mjs';
import { otherCheckState, requiredCheckState, runInFlight, runStillGoing, withUnfinishedRuns } from './check-state.mjs';
import { FAST_LEASE_MINUTES, FAST_LOCK_REF } from './landing-lock.mjs';
import { hasQueueLabel, readLockState } from './landing-state.mjs';
import { awaitRelease, readReleaseHold } from './release-hold.mjs';
import { RUNNER_RERUNS, cancelledRedVerdict, rerunVerdict } from './workflow-runs.mjs';

/**
 * How often `pnpm pr:land <n>` reads its own pull request's CI. One GraphQL read each, none from
 * the shared REST quota; a run takes minutes, so 20 s adds about 10 s on average.
 */
const OWN_CI_POLL_SECONDS = 20;

/** Rechecks after `main` moves under a decided fast path, before it takes the train instead. */
const MAIN_RECHECKS = 3;

/** The root inputs `main` changed since `base`; a `package.json` whose `scripts` alone changed is not one. */
function mainRootInputs(deps, base, mainFiles) {
  const roots = rootInputs(mainFiles);
  if (!roots.includes('package.json')) return roots;
  const read = (ref) => {
    try {
      return JSON.parse(deps.git.showFile?.(ref, 'package.json') ?? 'null');
    } catch {
      return null;
    }
  };
  return packageScriptChange(read(base), read('origin/main')) ? roots.filter((path) => path !== 'package.json') : roots;
}

/** The CI impact plan of `git diff --name-status` rows, or `null` when they could not be read. */
export function impactPlanOf(changes) {
  if (!Array.isArray(changes)) return null;
  return buildImpactPlan({
    files: changes.filter((change) => change.status !== 'D').map((change) => change.path),
    deletedFiles: changes.filter((change) => change.status === 'D').map((change) => change.path),
  });
}

/**
 * Run the tests the head shares with `main`, or reuse a proof. `proofs` maps `<main>:<head>` to a
 * result; after a pass on an older `main`, only what `main` changed since then can break it.
 */
function proveSharedTests({ deps, head, main, prFiles, mainFiles, proofs }) {
  const key = `${main}:${head}`;
  if (proofs?.has(key)) return proofs.get(key);
  let files = mainFiles;
  let since = null;
  for (const [earlier, result] of proofs ?? []) {
    const [oldMain, oldHead] = earlier.split(':');
    if (oldHead !== head || result.state !== 'passed' || !deps.git.isAncestor(oldMain, main)) continue;
    const delta = deps.git.diffNames(oldMain, main);
    if (Array.isArray(delta)) {
      files = delta;
      since = oldMain;
    }
  }
  // A signal during the run still removes its trial-merge worktree.
  const result = deps.sharedTests({ main, head, prFiles, mainFiles: files, onExit: deps.onExit }) ?? null;
  const proof = result && since ? { ...result, since } : result;
  if (proof) proofs?.set(key, proof);
  return proof;
}

/**
 * The fast-path verdict for `pr` against today's `main`. `runTests: false` reads only the cheap
 * rules and reuses a shared-tests proof for this `main`; without one that rule stays deferred.
 */
export function evaluateFastPath({ pr, deps, requiredContexts, allowFailing = [], proofs = null, runTests = true }) {
  const rollup = pr.statusCheckRollup ?? [];
  const checks = requiredCheckState({ rollup, requiredContexts });
  const sha = pr.headRefOid;
  const listed = otherCheckState({ rollup, requiredContexts, allowFailing });
  const other = checks.state === 'green'
    ? withUnfinishedRuns({ other: listed, allowFailing, listRuns: () => deps.gh.listWorkflowRuns(sha) })
    : listed;
  let mergeClean = null;
  let containsMain = null;
  let prFiles = null;
  let mainFiles = null;
  let fullPlan = null;
  let mainSha = null;
  let mainRoots = null;
  const fetched = deps.git.fetch(['main', pr.headRefName]);
  const have = fetched && (deps.git.hasCommit(sha) || (deps.git.fetch([sha]) && deps.git.hasCommit(sha)));
  if (have) {
    mergeClean = deps.git.mergeTreeClean('origin/main', sha);
    mainSha = deps.git.revParse('origin/main');
    containsMain = mainSha ? deps.git.isAncestor(mainSha, sha) : null;
    const base = deps.git.mergeBase('origin/main', sha);
    if (base) {
      const changes = deps.git.diffNameStatus(base, sha);
      mainFiles = deps.git.diffNames(base, 'origin/main');
      if (mainFiles) mainRoots = mainRootInputs(deps, base, mainFiles);
      if (changes) {
        prFiles = changes.map((change) => change.path);
        fullPlan = impactPlanOf(changes);
      }
    }
  }
  const lock = readLockState(deps);
  const inputs = { checks, other, mergeClean, containsMain, isDraft: pr.isDraft, prFiles, mainFiles, lock, fullPlan, mainRootInputs: mainRoots };
  let verdict = fastPathEligibility(inputs);
  if (needsSharedTests(verdict) && mainSha) {
    const key = `${mainSha}:${sha}`;
    const sharedTests = runTests || proofs?.has(key)
      ? proveSharedTests({ deps, head: sha, main: mainSha, prFiles, mainFiles, proofs })
      : null;
    if (sharedTests) verdict = fastPathEligibility({ ...inputs, sharedTests });
    else if (runTests) verdict = fastPathEligibility({ ...inputs, sharedTests: { state: 'error', detail: 'no result' } });
  }
  return { ...verdict, checks, other, mainSha };
}

export function takeFastLock(deps, token, number) {
  const body = () => ({
    pr: number,
    token,
    holder: deps.user,
    host: deps.host,
    acquiredAt: new Date(deps.now()).toISOString(),
    leaseMinutes: FAST_LEASE_MINUTES,
    via: 'pnpm pr:land (fast path)',
  });
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const lock = readLockState(deps, FAST_LOCK_REF);
    if (lock.state === 'free' && deps.gh.takeLock(FAST_LOCK_REF, body())) return true;
    if ((lock.state === 'stale' || lock.state === 'unreadable') && deps.gh.takeLock(FAST_LOCK_REF, body(), { force: true })) return true;
    deps.waitingFor?.('fast-path lock');
    deps.sleep(5);
  }
  return false;
}

/**
 * `{ merged, verdict }`: `verdict` is the first reading, which `landingRoute` routes when it did not merge.
 *
 * The last check and the merge run under the fast-path lock, which a train's merge also takes,
 * so no other lander's merge lands between them. `main` moving before that lock is rechecked,
 * its shared tests run outside the lock, up to `MAIN_RECHECKS` times before the train. A release
 * run is waited out before that lock; with `--no-wait` the pull request is queued instead.
 */
export function tryFastPath({ pr, deps, requiredContexts, args, token, deadline }) {
  const proofs = new Map();
  const evaluate = (runTests) => evaluateFastPath({ pr, deps, requiredContexts, allowFailing: args.allowFailing, proofs, runTests });
  const verdict = evaluate(true);
  deps.log(`fast path for PR #${pr.number}:`);
  for (const line of describeFastPath(verdict)) deps.log(`  ${line}`);
  if (!verdict.eligible) return { merged: false, verdict };
  for (let recheck = 0; ; recheck += 1) {
    const mayMerge = args.wait ? awaitRelease({ deps, deadline }) : !readReleaseHold(deps);
    if (!mayMerge) {
      deps.log('a release needs main still; queueing instead of merging directly');
      return { merged: false, verdict: null };
    }
    if (!takeFastLock(deps, token, pr.number)) {
      deps.log(`another fast-path merge kept ${FAST_LOCK_REF} for 30 s; taking the train`);
      return { merged: false, verdict: null };
    }
    const releaseFast = deps.onExit(() => deps.gh.releaseLock(FAST_LOCK_REF));
    let again;
    try {
      // `main` is read again here, right before the merge; the shared tests ran outside the lock.
      again = evaluate(false);
      if (again.eligible) return mergeDirectly({ pr, deps, verdict: again });
      if (!needsSharedTests(again)) {
        for (const line of describeFastPath(again).filter((l) => l.startsWith('FAIL'))) deps.log(`  now ${line}`);
        deps.log('no longer eligible; taking the train');
        return { merged: false, verdict: null };
      }
    } finally {
      releaseFast();
      deps.gh.releaseLock(FAST_LOCK_REF);
    }
    if (recheck >= MAIN_RECHECKS) {
      deps.log(`main moved again after ${MAIN_RECHECKS} rechecks; taking the train`);
      return { merged: false, verdict: null };
    }
    deps.log(`main moved to ${String(again.mainSha).slice(0, 9)} before the merge; checking again on it (recheck ${recheck + 1} of ${MAIN_RECHECKS})`);
    const proof = evaluate(true);
    for (const line of describeFastPath(proof).filter((l) => l.startsWith('FAIL') || l.includes('shared-tests-pass'))) deps.log(`  now ${line}`);
    if (!proof.eligible) {
      deps.log('no longer eligible; taking the train');
      return { merged: false, verdict: null };
    }
  }
}

function mergeDirectly({ pr, deps, verdict }) {
  // GitHub pins only the head (`sha`); the base is the `main` this lock-held check just read.
  const merged = deps.gh.mergePr(pr.number, { sha: pr.headRefOid, method: 'merge', title: `${pr.title} (#${pr.number})` });
  if (!merged.ok) {
    deps.log(`GitHub refused the fast-path merge (${merged.detail || 'no detail'}); taking the train`);
    return { merged: false, verdict: null };
  }
  deps.log(`PR #${pr.number} merged on the fast path at ${pr.headRefOid.slice(0, 9)}; post-merge CI on main still runs`);
  if (merged.sha && verdict.mainSha && deps.git.fetch(['main'])) {
    const parent = deps.git.revParse(`${merged.sha}^1`);
    if (parent && parent !== verdict.mainSha) {
      deps.error(`warning: the merge landed on ${parent.slice(0, 9)}, not the checked ${verdict.mainSha.slice(0, 9)}; the post-merge run on main is the check`);
    }
  }
  deps.gh.deleteBranch(pr.headRefName);
  if (hasQueueLabel(pr)) deps.gh.removeLabel(pr.number);
  return { merged: true, verdict };
}

/**
 * Run a pull request's own CI and wait for its verdict: mark a draft ready, which fires the one
 * run, then read its required contexts every `OWN_CI_POLL_SECONDS`. `green` and `red` carry the
 * last read; `stopped` says why it gave up, and the caller decides what that costs.
 */
export function awaitOwnCi({ pr, deps, args, requiredContexts, deadline, red = null }) {
  const { gh, log } = deps;
  // One rerun of only the failed jobs per head, when the runner rather than the code failed them
  // (`rerunVerdict`). `tryRerun` answers `rerun`, `wait` (the run still has jobs going; GitHub
  // reruns only a finished run), `not-run` (only cancellations: something replaced the run),
  // `capacity` (no runner took a job, rerun after rerun; `capacityReason` says which) or the reason
  // it hands the pull request back.
  let rerunHead = null;
  // Reruns of jobs no runner took, per head and per run: they judge no code, so they spend neither
  // the one rerun nor the attempt number that rerun expects.
  const runnerReruns = new Map();
  const runnerRerunsOf = new Map();
  let capacityReason = null;
  const tryRerun = (failed, sha, rollup) => {
    const spent = runnerReruns.get(sha) ?? 0;
    const unacquired = cancelledRedVerdict({ failed, jobsOf: (id) => gh.listRunJobs?.(id) ?? null, reruns: spent });
    if (unacquired.action === 'wait') return 'wait';
    if (unacquired.action === 'capacity') {
      capacityReason = `no runner took ${unacquired.names.join(', ')} after ${RUNNER_RERUNS} reruns of run ${unacquired.runIds.join(', ')}; that is runner capacity, not the code`;
      return 'capacity';
    }
    if (unacquired.action === 'rerun') {
      runnerReruns.set(sha, spent + 1);
      for (const id of unacquired.runIds) runnerRerunsOf.set(id, (runnerRerunsOf.get(id) ?? 0) + 1);
      if (unacquired.runIds.some((id) => !gh.rerunFailed(id))) return `GitHub refused to rerun run ${unacquired.runIds.join(', ')}`;
      log(`PR #${pr.number}: ${unacquired.names.join(', ')} was cancelled before any runner took it at ${sha.slice(0, 9)}; `
        + `rerunning run ${unacquired.runIds.join(', ')} on the same head (${spent + 1} of ${RUNNER_RERUNS})`);
      return 'rerun';
    }
    if (rerunHead === sha) return 'its failed jobs were rerun once already';
    if (!failed.some((check) => check.conclusion === 'FAILURE')) return 'not-run';
    const verdict = rerunVerdict({ failed, jobsOf: (id) => gh.listRunJobs?.(id) ?? null, flaky: args.flaky ?? [] });
    if (!verdict.rerun) return verdict.why;
    const ids = runIdsFromChecks(failed);
    if (ids.length === 0) return 'no workflow run to rerun was named';
    if (ids.some((id) => runStillGoing(rollup, id))) return 'wait';
    // A run on a second attempt was rerun already, by this lander or anyone; an unreadable attempt
    // is not a first.
    if (ids.some((id) => (gh.readRunAttempt?.(id) ?? null) !== 1 + (runnerRerunsOf.get(id) ?? 0))) return 'its run was rerun already';
    rerunHead = sha;
    if (ids.some((id) => !gh.rerunFailed(id))) return `GitHub refused to rerun run ${ids.join(', ')}`;
    log(`PR #${pr.number} is red on ${failed.map((check) => check.name).join(', ')} at ${sha.slice(0, 9)}, `
      + `${verdict.cause === 'flaky' ? 'named --flaky' : 'stopped before any step judged the code'}; `
      + `re-running only the failed jobs of run ${ids.join(', ')} once on the same head before handing it back`);
    return 'rerun';
  };
  let cancelledReads = 0;
  if (red) {
    const first = tryRerun(red, pr.headRefOid, pr.statusCheckRollup ?? []);
    if (first === 'capacity') return { state: 'stopped', reason: capacityReason, pr };
    if (!['rerun', 'wait', 'not-run'].includes(first)) return { state: 'red', failed: red, pr, reran: false, why: first };
    if (first !== 'rerun') log(`PR #${pr.number}'s red run is ${first === 'wait' ? 'still finishing' : 'cancelled, not failed'}; waiting before judging it`);
  } else if (pr.isDraft) {
    if (!gh.markReady(pr.number)) return { state: 'stopped', reason: 'GitHub refused to mark it ready, so its CI never started' };
    log(`PR #${pr.number} was a draft; marked ready, so its own CI runs now instead of a train's`);
  } else log(`PR #${pr.number}'s own CI is running on ${pr.headRefOid.slice(0, 9)}; waiting for it instead of a train`);
  let head = pr.headRefOid;
  let idle = 0;
  let refires = 0;
  let current = pr;
  while (deps.now() < deadline) {
    deps.waitingFor?.(rerunHead || runnerReruns.size > 0 ? 'rerun of an infrastructure failure' : 'CI running');
    deps.sleep(OWN_CI_POLL_SECONDS);
    current = gh.readPr(pr.number);
    if (current.state !== 'OPEN') return { state: 'stopped', reason: `it is ${String(current.state).toLowerCase()} now`, pr: current };
    if (current.isDraft) return { state: 'stopped', reason: 'it was turned back into a draft while its CI ran', pr: current };
    if (current.headRefOid !== head) {
      log(`PR #${pr.number}'s head moved to ${current.headRefOid.slice(0, 9)}; waiting for that push's CI`);
      head = current.headRefOid;
      idle = 0;
      cancelledReads = 0;
    }
    const rollup = current.statusCheckRollup ?? [];
    const checks = requiredCheckState({ rollup, requiredContexts });
    const other = otherCheckState({ rollup, requiredContexts, allowFailing: args.allowFailing });
    const inFlight = runInFlight(current);
    idle = checks.neverRan && !inFlight ? idle + 1 : 0;
    const step = trainCiStep({ checks, other, inFlight, emptyRollupObservations: idle, refires });
    if (step.action === 'refire') {
      log(`PR #${pr.number} reported no run after ${idle} reads; toggling draft to ask GitHub once`);
      gh.markDraft(pr.number);
      gh.markReady(pr.number);
      refires += 1;
      idle = 0;
    } else if (step.action === 'red') {
      const verdict = tryRerun(step.failed, current.headRefOid, rollup);
      if (verdict === 'rerun' || verdict === 'wait') continue;
      if (verdict === 'capacity') return { state: 'stopped', reason: capacityReason, pr: current };
      if (verdict === 'not-run') {
        cancelledReads += 1;
        if (cancelledReads >= EMPTY_BEFORE_REFIRE) {
          return { state: 'stopped', reason: `its run on ${current.headRefOid.slice(0, 9)} was cancelled and nothing replaced it`, pr: current };
        }
        continue;
      }
      const reran = rerunHead === current.headRefOid && verdict === 'its failed jobs were rerun once already';
      return { state: 'red', failed: step.failed, pr: current, reran, why: reran ? null : verdict };
    }
    else if (step.action === 'green'
      && withUnfinishedRuns({ other, allowFailing: args.allowFailing, listRuns: () => gh.listWorkflowRuns(head) }).state !== 'running') {
      return { state: 'green', pr: current };
    }
  }
  return { state: 'stopped', reason: `its CI gave no verdict within ${args.timeoutMinutes} minutes`, pr: current };
}
