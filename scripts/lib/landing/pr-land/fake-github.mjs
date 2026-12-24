/** A fake GitHub and Git for the landing tests: pull requests, their CI results, and every call made. */

import { REQUIRED_CONTEXTS, DRAFT_ROLLUP, green } from './recorded-rollup.mjs';

export function component(number, extra = {}) {
  return {
    number,
    title: `feat: change ${number}`,
    url: `https://github.com/wlsdks/ontology-atlas/pull/${number}`,
    state: 'OPEN',
    isDraft: true,
    mergeable: 'MERGEABLE',
    isCrossRepository: false,
    baseRefName: 'main',
    headRefName: `feat/change-${number}`,
    headRefOid: `${number}`.padEnd(40, 'c'),
    statusCheckRollup: DRAFT_ROLLUP,
    files: [`src/change-${number}.ts`],
    body: 'No change record: a landing fixture',
    ...extra,
  };
}

/** A ready pull request whose own CI is green. */
export const ready = (number, extra = {}) => component(number, { isDraft: false, statusCheckRollup: green(), ...extra });

export const MAIN = 'main'.padEnd(40, '0');

/**
 * An in-memory GitHub and Git.
 *
 * - `ownCi(number, reruns)` decides a pull request's own rollup once it is marked ready.
 * - `onOwnCiRead(pr, reads)` may change a pull request while its own CI is awaited.
 * - `ownRuns(sha)` is the workflow runs listed for a head; `jobs(runId)` counts a run's jobs.
 * - `runJobs(runId, attempt)` lists a run's jobs on that attempt; `null` reads as unreadable.
 * - `mainMoves()` is the files `main` changed since a pull request's merge base; any puts every
 *   head behind `main`.
 * - `mainHead()` is `origin/main`'s sha now; a test moves `main` by returning another.
 * - `mainConflicts` is the set of numbers whose trial merge onto `main` conflicts.
 * - `mainRun(workflow, events)` answers `readMainRun`; the default is a green run of today on main's head.
 * - `mainChecks(workflow)` is main's newest own run of a check that holds merges; the default started at the world's first moment.
 * - `sharedTests(input)` and `fastChecks(input)` answer those runs; every call is in `calls`.
 * - `landings` holds each line the landing log wrote.
 */
export function fakeWorld({ prs = [], ownCi = () => green(), onOwnCiRead = () => {}, mainMoves = () => [], ownRuns = () => [], jobs = () => 0, runJobs = () => null, mainHead = () => MAIN, mainConflicts = new Set(), mainRun = null, mainChecks = null, sharedTests = () => ({ state: 'passed', detail: 'every command exited 0' }), fastChecks = () => ({ state: 'reused' }) } = {}) {
  const calls = [];
  const events = [];
  let clock = Date.parse('2026-09-26T10:00:00Z');
  const checked = { startedAt: clock, headSha: MAIN };
  const pulls = new Map(prs.map((pr) => [pr.number, { ...pr }]));
  const call = (name, callback) => (...args) => {
    calls.push([name, ...args]);
    return callback(...args);
  };
  const holdsRun = (pr, runId) => (pr.statusCheckRollup ?? []).some((check) => String(check.detailsUrl ?? '').includes(`/runs/${runId}/`));

  const gh = {
    readPr: call('readPr', (number) => {
      const pr = pulls.get(number);
      if (pr.ownCiPolls !== undefined && pr.state === 'OPEN') {
        pr.ownCiPolls += 1;
        onOwnCiRead(pr, pr.ownCiPolls);
        // Its own run: in flight on the first read after ready, decided on the second.
        if (pr.state === 'OPEN') pr.statusCheckRollup = pr.ownCiPolls >= 2
          ? ownCi(number, pr.ownCiReruns ?? 0)
          : REQUIRED_CONTEXTS.map((name) => ({ name, status: 'IN_PROGRESS', conclusion: '', startedAt: '2026-09-26T10:01:00Z' }));
      }
      return { ...pr };
    }),
    readChangedFiles: (number) => pulls.get(number).files,
    readRequiredContexts: () => ({ contexts: REQUIRED_CONTEXTS, failure: null }),
    readMainRun: (...args) => (mainRun ? mainRun(...args) : { conclusion: 'success', createdAt: new Date(clock).toISOString(), url: 'https://x/green', headSha: MAIN }),
    newestMainChecks: (workflow) => (mainChecks ? mainChecks(workflow) : checked),
    readMainHead: () => ({ sha: MAIN, at: checked.startedAt }),
    startOnMain: call('startOnMain', () => true),
    mergePr: call('mergePr', (number) => {
      pulls.get(number).state = 'MERGED';
      return { ok: true, detail: '{"merged":true}' };
    }),
    markReady: call('markReady', (number) => {
      Object.assign(pulls.get(number), { isDraft: false, ownCiPolls: 0 });
      return true;
    }),
    markDraft: call('markDraft', () => true),
    listWorkflowRuns: call('listWorkflowRuns', (sha) => ownRuns(sha)),
    countRunJobs: (runId) => jobs(runId),
    listRunJobs: call('listRunJobs', (runId, { everyAttempt = false } = {}) => {
      const attempt = gh.readRunAttempt(runId);
      if (attempt === null) return null;
      if (!everyAttempt) return runJobs(Number(runId), attempt);
      const attempts = Array.from({ length: attempt }, (_, index) => runJobs(Number(runId), index + 1));
      return attempts.includes(null) ? null : attempts.flat();
    }),
    readRunAttempt: (runId) => {
      const pr = [...pulls.values()].find((candidate) => holdsRun(candidate, runId));
      return pr ? 1 + (pr.ownCiReruns ?? 0) : null;
    },
    rerunFailed: call('rerunFailed', (runId) => {
      // Only the failed jobs go again; the pull request's own run is in flight until they end.
      for (const pr of pulls.values()) if (holdsRun(pr, runId)) Object.assign(pr, { ownCiReruns: (pr.ownCiReruns ?? 0) + 1, ownCiPolls: 0 });
      return true;
    }),
  };

  const byHead = (sha) => [...pulls.values()].find((pr) => pr.headRefOid === sha);
  const git = {
    fetch: () => true,
    prune: () => true,
    deleteBranch: call('deleteBranch', () => null),
    revParse: () => mainHead(),
    hasCommit: () => true,
    mergeTreeClean: (main, sha) => !mainConflicts.has(byHead(sha)?.number),
    mergeBase: () => 'base'.padEnd(40, '0'),
    diffNames: (from, to) => (to === mainHead() ? mainMoves() : byHead(to)?.files ?? []),
    isAncestor: () => mainMoves().length === 0,
  };

  const out = [];
  const landings = [];
  const deps = {
    gh,
    git,
    now: () => clock,
    sleep: (seconds) => {
      events.push('sleep');
      clock += seconds * 1000;
    },
    log: (line) => out.push(line),
    error: (line) => out.push(`ERROR ${line}`),
    clearLanded: call('clearLanded', () => {}),
    sharedTests: call('sharedTests', (input) => sharedTests(input)),
    fastChecks: call('fastChecks', (input) => fastChecks(input)),
    recordLanding: (line) => landings.push(line),
  };
  return { deps, calls, events, out, pulls, landings, io: { log: (l) => out.push(l), error: (l) => out.push(`ERROR ${l}`) } };
}

export const called = (world, name) => world.calls.filter(([call]) => call === name);
