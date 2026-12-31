/** Merging a green pull request: what `main` allows, the tests it shares with `main`, and the merge. */

import { PREFIX as INTEGRATION_BRANCH } from '../../../landing/integration.mjs';
import { ownVerdict, readChecks } from './check-state.mjs';
import { CONFLICT_INSTRUCTION, refuseLanding } from './landing-refusals.mjs';
import { redOnMain, startChecksOfHead, startMainChecks, startWholeRunIfDue, startWholeRuns, startWholeRustRunIfDue } from './main-health.mjs';

/** GitHub refuses a merge while another one is moving `main`, or while it still tries this one. */
const MERGE_ATTEMPTS = 6;
const MERGE_RETRY_SECONDS = 10;
/** The branches `pnpm desktop:release-run` puts a release's download facts on. */
const DOWNLOAD_FACTS_BRANCH = 'chore/download-facts-';

const short = (sha) => String(sha).slice(0, 9);

/** `main` failed one of its own hourly checks: nothing merges but the repair. `again` leaves out what the first read said. */
function heldByRedMain({ pr, deps, args, again = false }) {
  const { red, unread } = redOnMain(deps);
  if (!again) for (const name of unread) deps.error(`warning: the ${name} on main could not be read; merging without its verdict`);
  if (red.length === 0) return false;
  const lines = red.map(({ name, url, failedJobs, rerunning }) => `the ${name} failed${rerunning ? ' and is being rerun' : ''}: ${failedJobs.join(', ') || 'no job ran'} ${url}`);
  if (args.repairsMain) {
    if (!again) deps.log(`main is red (${lines.join('; ')}); merging PR #${pr.number} as its repair`);
    return false;
  }
  deps.error(`PR #${pr.number} is green, but main is red, so nothing merges until it is repaired:`);
  for (const line of lines) deps.error(`  ${line}`);
  // A repair may have landed with no start left to check it: no refused landing merges, so none would start one.
  const start = startChecksOfHead(deps);
  if (start) deps.error(`  ${start}`);
  deps.error('  `pnpm pr:land <number> --repairs-main` merges the pull request that repairs it.');
  const ended = red.filter(({ rerunning }) => !rerunning);
  if (ended.length > 0) deps.error(`  When the runner failed and not the code, \`${ended.map(({ databaseId }) => `gh run rerun ${databaseId} --failed`).join(' && ')}\` runs it again.`);
  deps.error(`  Once that run, or a later one of main, is green, \`pnpm pr:land ${pr.number}\` again: its own run still counts.`);
  return true;
}

/** Why `head` cannot merge onto `main` as Git sees it, or `null`. */
function trialRefusal(deps, main, head) {
  const clean = deps.git.mergeTreeClean(main, head);
  if (clean) return null;
  return clean === false ? CONFLICT_INSTRUCTION : `could not be merged onto main@${short(main)} here to try it; \`pnpm pr:land\` it again.`;
}

/**
 * Why the merge of `pr` onto today's `main` must not happen, or `null`. A head that contains `main`
 * was tested by its own run on the tree that lands. For one behind it, the contracts and the tests
 * that reach both sides run here on the trial merge. `main` moving meanwhile is not chased: the
 * trial merge must still be clean, and `main`'s next run checks the rest.
 */
function refusedOnMain({ pr, deps }) {
  const { git, log } = deps;
  const { number, headRefOid: head } = pr;
  if (!git.fetch(['main', pr.headRefName]) || !(git.hasCommit(head) || (git.fetch([head]) && git.hasCommit(head)))) {
    return 'could not be fetched with main; try again once GitHub answers.';
  }
  const main = git.revParse('origin/main');
  if (git.isAncestor(main, head)) {
    log(`PR #${number} contains main@${short(main)}, so its own run tested the tree that lands`);
    return null;
  }
  const conflict = trialRefusal(deps, main, head);
  if (conflict) return conflict;
  const base = git.mergeBase(main, head);
  const prFiles = base && git.diffNames(base, head);
  const mainFiles = base && git.diffNames(base, main);
  if (!prFiles || !mainFiles) return 'and main could not be compared, so the tests they share are unknown; try again.';
  log(`PR #${number} is behind main@${short(main)}; running the contracts and the tests that reach both sides on the trial merge`);
  const tests = deps.sharedTests({ main, head, prFiles, mainFiles });
  if (tests.state === 'failed') {
    return `fails on the trial merge with main, though each is green alone: ${tests.detail}\n`
      + `    ${tests.command}\n`
      + '  Merge main into the branch, fix it there and push:\n'
      + '    git fetch origin && git merge origin/main\n'
      + `  Then \`pnpm pr:land ${number}\` again.`;
  }
  if (tests.state !== 'passed') {
    return `was not judged on the trial merge with main: ${tests.detail}\n`
      + `  Put that right here and \`pnpm pr:land ${number}\` again, or merge origin/main into the branch and push,\n`
      + '  so that its own run tests the tree that lands.';
  }
  if (tests.failsOnMain?.length > 0) {
    const them = tests.failsOnMain.join(', ');
    // A green run of an older commit says nothing about what merged since, which may have broken them.
    if (redOnMain(deps).green !== main) {
      return `was not judged: main@${short(main)} alone already fails ${them} on this computer, and its own runs on GitHub have not passed that commit.\n`
        + `  ${startChecksOfHead(deps) ?? "main's head already has its runs; `pnpm main:health` says how they ended."}\n`
        + `  Once they are green, or main or this computer is repaired, \`pnpm pr:land ${number}\` again.`;
    }
    log(`main alone fails ${them} the same way on this computer while its own runs on GitHub passed that commit, so that does not hold PR #${number}`);
  }
  git.fetch(['main']);
  const now = git.revParse('origin/main');
  if (now === main) return null;
  const moved = trialRefusal(deps, now, head);
  if (!moved) log(`main moved to ${short(now)} during those tests; PR #${number} still merges cleanly onto it, and main's next run checks the rest`);
  return moved;
}

/** Ask GitHub for the merge of exactly this head, again while it is busy with another one. */
function mergeHead({ pr, deps }) {
  const { gh, log } = deps;
  const { number, headRefOid: sha } = pr;
  for (let attempt = 1; ; attempt += 1) {
    const merged = gh.mergePr(number, { sha, title: `${pr.title} (#${number})` });
    if (merged.ok) return { state: 'merged' };
    const now = gh.readPr(number);
    if (now.state === 'MERGED') return { state: 'merged' };
    const refusal = refuseLanding(now);
    if (refusal) return { state: 'refused', why: refusal };
    if (now.headRefOid !== sha) return { state: 'changed', pr: now };
    const detail = merged.detail || 'no detail';
    if (attempt >= MERGE_ATTEMPTS) return { state: 'refused', why: `was refused by GitHub ${attempt} times: ${detail}` };
    log(`GitHub refused the merge (${detail.split('\n')[0]}); asking again`);
    deps.waitingFor?.('GitHub to merge');
    deps.sleep(MERGE_RETRY_SECONDS);
  }
}

/**
 * Merge a pull request whose own run is green: `merged`; `refused`, said to its author; or
 * `changed` with the pull request as it is now, when its head or its checks moved meanwhile.
 */
export function mergeGreen({ pr, deps, args, requiredContexts }) {
  const { gh, log, error } = deps;
  const refused = (why) => {
    error(`PR #${pr.number} ${why}`);
    return { state: 'refused' };
  };
  if (heldByRedMain({ pr, deps, args })) return { state: 'refused' };
  const why = refusedOnMain({ pr, deps });
  if (why) return refused(why);

  // Those tests take minutes: read the pull request and its checks once more, right before the merge.
  const fresh = gh.readPr(pr.number);
  if (fresh.state === 'MERGED') return { state: 'merged' };
  const refusal = refuseLanding(fresh) ?? (fresh.isDraft ? 'was turned back into a draft, so it is not merged.' : null);
  if (refusal) return refused(refusal);
  const { checks, other } = readChecks({ pr: fresh, deps, requiredContexts, allowFailing: args.allowFailing });
  if (fresh.headRefOid !== pr.headRefOid || ownVerdict({ checks, other }).state !== 'green') {
    log(`PR #${pr.number} changed since its run was read; reading its own CI again`);
    return { state: 'changed', pr: fresh };
  }
  // `main` may have turned red since.
  if (heldByRedMain({ pr, deps, args, again: true })) return { state: 'refused' };
  const merged = mergeHead({ pr: fresh, deps });
  if (merged.state === 'refused') return refused(merged.why);
  if (merged.state === 'changed') return merged;
  log(`PR #${pr.number} is merged at ${short(fresh.headRefOid)}; main's next run, at most an hour apart, covers it`);
  const kept = deps.git.deleteBranch(fresh.headRefName, fresh.headRefOid);
  if (kept) log(`kept ${fresh.headRefName} on GitHub: ${kept}`);
  startMainChecks(deps, { repair: args.repairsMain });
  // The website names a new release as soon as its facts are on main (`refreshDownloadPage`).
  if (fresh.headRefName.startsWith(DOWNLOAD_FACTS_BRANCH)) {
    if (gh.startOnMain('deploy-pages.yml')) log('started the website, which names the new release');
    else error('warning: the website could not be started, so it does not name the new release yet; start it: `gh workflow run deploy-pages.yml --ref main`');
  }
  if (fresh.headRefName.startsWith(INTEGRATION_BRANCH)) startWholeRuns(deps);
  else {
    startWholeRunIfDue(deps);
    startWholeRustRunIfDue(deps);
  }
  deps.git.prune();
  return { state: 'merged' };
}
