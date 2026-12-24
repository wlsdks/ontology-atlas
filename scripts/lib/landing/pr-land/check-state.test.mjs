import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { REQUIRED_CONTEXTS, RECORDED_ROLLUP, GREEN_ROLLUP, DRAFT_ROLLUP, ROLLUP_WITH_RED_UNREQUIRED, UNACQUIRED_CHECK, UNACQUIRED_RUN_ID, UNACQUIRED_RUN_JOBS, green } from './recorded-rollup.mjs';
import { EMPTY_BEFORE_REFIRE, ciStep, ownVerdict, runInFlight, requiredCheckState, otherCheckState } from './check-state.mjs';
import { RUNNER_RERUNS, brokenRuns, cancelledRedVerdict, rerunVerdict, runIdsFromChecks } from './workflow-runs.mjs';

/** One read of a rollup, the way a landing reads it. */
const stepOf = (rollup, extra = {}) => ciStep({
  checks: requiredCheckState({ rollup, requiredContexts: REQUIRED_CONTEXTS }),
  other: otherCheckState({ rollup, requiredContexts: REQUIRED_CONTEXTS, allowFailing: extra.allowFailing ?? [] }),
  inFlight: runInFlight({ statusCheckRollup: rollup }),
  emptyRollupObservations: extra.empty ?? 0,
  refires: extra.refires ?? 0,
});

describe('the required contexts, read from the protection', () => {
  it('is red when one required context failed, even with ten green ones', () => {
    const verdict = requiredCheckState({ rollup: RECORDED_ROLLUP, requiredContexts: REQUIRED_CONTEXTS });
    assert.equal(verdict.state, 'failed');
    assert.deepEqual(verdict.failed.map((check) => check.name), ['Unit · Contract']);
    assert.match(verdict.failed[0].url, /actions\/runs\//);
  });

  /**
   * Every context reports twice, `SKIPPED` as a draft and then for real; keeping whichever came last
   * would read a real FAILURE as never ran.
   */
  it('resolves a name that reported twice, so a draft skip cannot bury a real failure', () => {
    const draftTwin = (name) => ({ name, status: 'COMPLETED', conclusion: 'SKIPPED', startedAt: '2026-09-12T13:20:00Z', completedAt: '2026-09-12T13:20:01Z' });
    const real = (name, conclusion) => ({
      name, status: 'COMPLETED', conclusion, startedAt: '2026-09-12T13:38:00Z', completedAt: '2026-09-12T13:42:30Z',
      detailsUrl: 'https://github.com/wlsdks/ontology-atlas/actions/runs/34696960152/job/1',
    });
    const mixed = [
      real('Unit · Contract', 'FAILURE'),
      ...REQUIRED_CONTEXTS.filter((name) => name !== 'Unit · Contract').map((name) => real(name, 'SUCCESS')),
      ...REQUIRED_CONTEXTS.map(draftTwin),
      draftTwin('Playwright (chromium ${{ matrix.shard }}/3)'),
    ];
    for (const rollup of [mixed, [...mixed].reverse()]) {
      const verdict = requiredCheckState({ rollup, requiredContexts: REQUIRED_CONTEXTS });
      assert.equal(verdict.state, 'failed', 'a real failure must end the wait, not poll');
      assert.deepEqual(verdict.failed.map((check) => check.name), ['Unit · Contract']);
      assert.deepEqual(verdict.skipped, []);
    }
  });

  /** A cancelled run and a newer live run for the same name: recency settles it, by `startedAt`. */
  it('treats a cancelled context as pending when a newer run for the same head is live', () => {
    const superseded = (name) => ({ name, status: 'COMPLETED', conclusion: 'CANCELLED', startedAt: '2026-09-12T14:34:27Z', completedAt: '2026-09-12T14:34:27Z' });
    const live = (name) => ({ name, status: 'IN_PROGRESS', conclusion: null, startedAt: '2026-09-12T14:34:55Z', completedAt: '0001-01-01T00:00:00Z' });
    const rollup = REQUIRED_CONTEXTS.flatMap((name) => [superseded(name), live(name)]);
    assert.equal(requiredCheckState({ rollup, requiredContexts: REQUIRED_CONTEXTS }).state, 'waiting');
    assert.equal(requiredCheckState({ rollup: [...rollup].reverse(), requiredContexts: REQUIRED_CONTEXTS }).state, 'waiting');
    assert.equal(requiredCheckState({ rollup: REQUIRED_CONTEXTS.map(superseded), requiredContexts: REQUIRED_CONTEXTS }).state, 'failed');
  });

  it('takes the later of two real verdicts, which is what a rerun means', () => {
    const first = { name: 'MCP', status: 'COMPLETED', conclusion: 'FAILURE', completedAt: '2026-09-12T13:00:00Z' };
    const rerun = { name: 'MCP', status: 'COMPLETED', conclusion: 'SUCCESS', completedAt: '2026-09-12T14:00:00Z' };
    const rest = GREEN_ROLLUP.filter((run) => run.name !== 'MCP');
    assert.equal(requiredCheckState({ rollup: [...rest, first, rerun], requiredContexts: REQUIRED_CONTEXTS }).state, 'green');
    assert.equal(requiredCheckState({ rollup: [...rest, rerun, first], requiredContexts: REQUIRED_CONTEXTS }).state, 'green');
  });

  it('ends on a cancelled required context, not only a failed one', () => {
    const rollup = GREEN_ROLLUP.map((run) => (run.name === 'Unit · Contract' ? { ...run, conclusion: 'CANCELLED' } : run));
    assert.deepEqual(requiredCheckState({ rollup, requiredContexts: REQUIRED_CONTEXTS }).failed.map((c) => c.conclusion), ['CANCELLED']);
  });

  it('refuses a draft skip as green, because a skipped job executed no line', () => {
    const verdict = requiredCheckState({ rollup: DRAFT_ROLLUP, requiredContexts: REQUIRED_CONTEXTS });
    assert.equal(verdict.state, 'waiting');
    assert.equal(verdict.skipped.length, 8);
    assert.equal(verdict.neverRan, true);
  });

  it('waits for a running context and for one that has not reported at all', () => {
    const running = GREEN_ROLLUP.map((run) => (run.name === 'MCP' ? { ...run, status: 'IN_PROGRESS', conclusion: null } : run));
    assert.deepEqual(requiredCheckState({ rollup: running, requiredContexts: REQUIRED_CONTEXTS }).pending, ['MCP']);
    const silent = requiredCheckState({ rollup: GREEN_ROLLUP.filter((run) => run.name !== 'MCP'), requiredContexts: REQUIRED_CONTEXTS });
    assert.deepEqual(silent.missing, ['MCP']);
  });

  it('does not ask GitHub again while a run is on its way', () => {
    const queued = { name: 'MCP', status: 'QUEUED', conclusion: null, startedAt: '2026-09-12T14:34:11Z' };
    assert.equal(runInFlight({ statusCheckRollup: [queued] }), true);
    assert.equal(runInFlight({ statusCheckRollup: [] }), false);
    assert.equal(stepOf([queued], { empty: 0 }).action, 'wait');
    // An empty rollup is the gap between marking a draft ready and GitHub registering its run set.
    assert.equal(stepOf([], { empty: 1 }).action, 'wait');
    assert.equal(stepOf([], { empty: EMPTY_BEFORE_REFIRE }).action, 'refire');
    assert.equal(stepOf([], { empty: 9, refires: 1 }).action, 'wait');
  });

  it('ignores a green check nobody required', () => {
    const verdict = requiredCheckState({
      rollup: [...GREEN_ROLLUP, { name: 'Verify unsigned Windows x64 beta', status: 'IN_PROGRESS', conclusion: null }],
      requiredContexts: REQUIRED_CONTEXTS,
    });
    assert.equal(verdict.state, 'green');
  });
});


describe('checks main does not require', () => {
  it('reads a red unrequired lane as red, naming it with its job URL, once the required ones are done', () => {
    const verdict = otherCheckState({ rollup: ROLLUP_WITH_RED_UNREQUIRED, requiredContexts: REQUIRED_CONTEXTS });
    assert.deepEqual(verdict.failed.map((c) => c.name), ['Verify unsigned Windows x64 beta']);
    assert.match(verdict.failed[0].url, /34720027112/);
    assert.equal(requiredCheckState({ rollup: ROLLUP_WITH_RED_UNREQUIRED, requiredContexts: REQUIRED_CONTEXTS }).state, 'green');
    assert.equal(stepOf(ROLLUP_WITH_RED_UNREQUIRED).action, 'red');
    const stillRunning = ROLLUP_WITH_RED_UNREQUIRED.map((run) => (run.name === 'MCP' ? { ...run, status: 'IN_PROGRESS', conclusion: null } : run));
    assert.equal(stepOf(stillRunning).action, 'wait');
  });

  it('lands when the failing lane is accepted by name', () => {
    assert.equal(stepOf(ROLLUP_WITH_RED_UNREQUIRED, { allowFailing: ['Verify unsigned Windows x64 beta'] }).action, 'green');
  });

  it('refuses a red required context however it is named, so the escape cannot reach one', () => {
    for (const allowFailing of [[], ['Unit · Contract']]) {
      assert.equal(stepOf(RECORDED_ROLLUP, { allowFailing }).action, 'red');
    }
  });

  it('ignores a cancelled job whose workflow ran again on the same head, even under a name the rerun never reports', () => {
    const job = (name, run, conclusion) => ({
      name, status: 'COMPLETED', conclusion, workflowName: 'E2E smoke',
      detailsUrl: `https://github.com/wlsdks/ontology-atlas/actions/runs/${run}/job/1`,
    });
    const rollup = [
      ...REQUIRED_CONTEXTS.map((name) => ({ name, status: 'COMPLETED', conclusion: 'SUCCESS' })),
      job('Playwright (chromium ${{ matrix.shard }}/3)', 44345450845, 'CANCELLED'),
      job('Playwright (web surface)', 44345450845, 'CANCELLED'),
      job('Playwright (web surface)', 44345543916, 'SUCCESS'),
    ];
    assert.equal(otherCheckState({ rollup, requiredContexts: REQUIRED_CONTEXTS }).state, 'clear');
    const unreplaced = rollup.filter((check) => !String(check.detailsUrl).includes('44345543916'));
    assert.equal(otherCheckState({ rollup: unreplaced, requiredContexts: REQUIRED_CONTEXTS }).state, 'failed');
    const failedNotCancelled = [...rollup, job('Old red lane', 44345450845, 'FAILURE')];
    assert.deepEqual(otherCheckState({ rollup: failedNotCancelled, requiredContexts: REQUIRED_CONTEXTS }).failed.map((c) => c.name), ['Old red lane']);
  });

  it('treats a skipped unrequired lane as no failure', () => {
    const rollup = [
      ...REQUIRED_CONTEXTS.map((name) => ({ name, status: 'COMPLETED', conclusion: 'SUCCESS' })),
      { name: 'inactive lane', status: 'COMPLETED', conclusion: 'SKIPPED' },
    ];
    assert.equal(otherCheckState({ rollup, requiredContexts: REQUIRED_CONTEXTS }).state, 'clear');
    assert.equal(stepOf(rollup).action, 'green');
  });

  it('waits for an unrequired lane still running after every required context is green', () => {
    const rollup = [
      ...REQUIRED_CONTEXTS.map((name) => ({ name, status: 'COMPLETED', conclusion: 'SUCCESS' })),
      { name: 'Verify unsigned Windows x64 beta', status: 'IN_PROGRESS', conclusion: '' },
    ];
    const other = otherCheckState({ rollup, requiredContexts: REQUIRED_CONTEXTS });
    assert.equal(other.state, 'running');
    assert.deepEqual(other.running, ['Verify unsigned Windows x64 beta']);
    assert.equal(stepOf(rollup).action, 'wait');
    assert.equal(stepOf(rollup, { allowFailing: ['Verify unsigned Windows x64 beta'] }).action, 'green');
  });
});

describe('what its own run says about a head', () => {
  const run = (name, status, conclusion = null) => ({ name, status, conclusion, workflowName: 'Checks', startedAt: '2026-12-14T23:36:23Z' });
  const lanes = (status, conclusion) => [run('Check impact plan', 'COMPLETED', 'SUCCESS'), run('MCP', status, conclusion)];
  // Protection requires one context, which GitHub creates only after the lanes it needs finish.
  const verdict = (rollup) => ownVerdict({
    checks: requiredCheckState({ rollup, requiredContexts: ['Required checks'] }),
    other: otherCheckState({ rollup, requiredContexts: ['Required checks'] }),
  });

  it('is green only when the required context passed and nothing else is red or running', () => {
    const required = run('Required checks', 'COMPLETED', 'SUCCESS');
    assert.equal(verdict([...lanes('COMPLETED', 'SUCCESS'), required]).state, 'green');
    assert.equal(verdict([...lanes('IN_PROGRESS'), required]).state, 'running');
    assert.deepEqual(verdict([...lanes('COMPLETED', 'FAILURE'), required]).failed.map((check) => check.name), ['MCP']);
  });

  it('runs before the required context exists, and is unrun when every job was skipped or none came', () => {
    assert.equal(verdict(lanes('IN_PROGRESS')).state, 'running');
    assert.equal(verdict(DRAFT_ROLLUP.concat(run('Required checks', 'COMPLETED', 'SKIPPED'))).state, 'unrun');
    assert.equal(verdict([]).state, 'unrun');
  });
});

describe('a red of jobs no runner took', () => {
  const step = stepOf([...green(), UNACQUIRED_CHECK]);
  const recorded = (id) => (Number(id) === UNACQUIRED_RUN_ID ? UNACQUIRED_RUN_JOBS : null);
  const withLint = (change) => () => UNACQUIRED_RUN_JOBS.map((job) => (job.name === UNACQUIRED_CHECK.name ? { ...job, ...change } : job));

  it('reads run 48642893325 as red on its cancelled macOS lint alone', () => {
    assert.equal(step.action, 'red');
    assert.deepEqual(step.failed, [{ name: 'Lint Rust on macOS', conclusion: 'CANCELLED', url: UNACQUIRED_CHECK.detailsUrl }]);
  });

  it('reruns that run until the limit, then names runner capacity', () => {
    for (let reruns = 0; reruns < RUNNER_RERUNS; reruns += 1) {
      assert.deepEqual(cancelledRedVerdict({ failed: step.failed, jobsOf: recorded, reruns }), { action: 'rerun', runIds: [String(UNACQUIRED_RUN_ID)], names: ['Lint Rust on macOS'] });
    }
    assert.equal(cancelledRedVerdict({ failed: step.failed, jobsOf: recorded, reruns: RUNNER_RERUNS }).action, 'capacity');
  });

  it('leaves a job that a runner took, or that ran steps, to the red it was', () => {
    assert.equal(cancelledRedVerdict({ failed: step.failed, jobsOf: withLint({ runner_name: 'GitHub Actions 1' }) }).action, 'none');
    assert.equal(cancelledRedVerdict({ failed: step.failed, jobsOf: withLint({ steps: 3 }) }).action, 'none');
  });

  it('leaves a real failure, an unreadable run and a check with no run to the red it was', () => {
    assert.equal(cancelledRedVerdict({ failed: [...step.failed, { name: 'MCP', conclusion: 'FAILURE', url: UNACQUIRED_CHECK.detailsUrl }], jobsOf: recorded }).action, 'none');
    assert.equal(cancelledRedVerdict({ failed: step.failed, jobsOf: () => null }).action, 'none');
    assert.equal(cancelledRedVerdict({ failed: [{ ...step.failed[0], url: null }], jobsOf: recorded }).action, 'none');
    assert.equal(cancelledRedVerdict({ failed: [], jobsOf: recorded }).action, 'none');
  });

  it('waits while the job is queued again or another job of its run still goes', () => {
    const rerun = () => UNACQUIRED_RUN_JOBS.map((job) => (job.name === UNACQUIRED_CHECK.name ? { ...job, id: 1, status: 'queued', conclusion: null } : job));
    assert.equal(cancelledRedVerdict({ failed: step.failed, jobsOf: rerun }).action, 'wait', 'the rollup still shows attempt 1');
    const sibling = () => UNACQUIRED_RUN_JOBS.map((job) => (job.name === 'Test Rust on macOS' ? { ...job, status: 'in_progress', conclusion: null } : job));
    assert.equal(cancelledRedVerdict({ failed: step.failed, jobsOf: sibling }).action, 'wait');
  });
});

describe('a failed job reruns only when the runner failed it', () => {
  const check = { name: 'MCP', conclusion: 'FAILURE', url: 'https://github.com/wlsdks/ontology-atlas/actions/runs/77/job/5' };
  const jobs = (stopped) => () => [{ id: 5, name: 'MCP', status: 'completed', conclusion: 'failure', runner_name: 'r', steps: 9, stopped_steps: stopped }];

  it('reruns a job that stopped at a setup step or at no step at all', () => {
    for (const stopped of [['Install dependencies'], ['Checkout'], ['Set up job'], ['Setup Node.js'], []]) {
      assert.deepEqual(rerunVerdict({ failed: [check], jobsOf: jobs(stopped) }), { rerun: true, cause: 'infrastructure' }, stopped.join() || 'no step');
    }
  });

  it('never reruns a job that stopped at a test, lint or build step', () => {
    for (const stopped of [['Run affected MCP boundary evidence'], ['Lint Rust with clippy'], ['Install dependencies', 'Rust tests of the portable crates']]) {
      const verdict = rerunVerdict({ failed: [check], jobsOf: jobs(stopped) });
      assert.equal(verdict.rerun, false, stopped.join());
      assert.match(verdict.why, new RegExp(`failed at ${stopped.at(-1)}, which judges the code`));
    }
  });

  it('lets the aggregate that reads the lanes cast no vote, so the lanes behind it decide', () => {
    const aggregate = { name: 'Required checks', conclusion: 'FAILURE', url: 'https://github.com/wlsdks/ontology-atlas/actions/runs/77/job/2' };
    const live = (stopped, conclusion = 'failure') => () => [
      { id: 2, name: 'Required checks', status: 'completed', conclusion: 'failure', runner_name: 'r', steps: 1, stopped_steps: ['Require every lane'] },
      { id: 5, name: 'MCP', status: 'completed', conclusion, runner_name: 'r', steps: 9, stopped_steps: stopped },
    ];
    assert.deepEqual(rerunVerdict({ failed: [aggregate], jobsOf: live(['Install dependencies']) }), { rerun: true, cause: 'infrastructure' });
    assert.equal(rerunVerdict({ failed: [aggregate], jobsOf: live(['Run affected MCP boundary evidence']) }).rerun, false);
    assert.deepEqual(rerunVerdict({ failed: [aggregate], jobsOf: live(['Run affected MCP boundary evidence']), flaky: ['MCP'] }), { rerun: true, cause: 'flaky' });
    assert.match(rerunVerdict({ failed: [aggregate], jobsOf: live([], 'skipped') }).why, /only a job that reads other jobs failed/);
  });

  it('reruns a context named --flaky without reading its jobs, and not an unreadable one', () => {
    assert.deepEqual(rerunVerdict({ failed: [check], jobsOf: () => assert.fail('a named flake needs no job read'), flaky: ['MCP'] }), { rerun: true, cause: 'flaky' });
    assert.equal(rerunVerdict({ failed: [check], jobsOf: () => null }).rerun, false);
    assert.equal(rerunVerdict({ failed: [{ ...check, conclusion: 'CANCELLED' }], jobsOf: jobs([]) }).rerun, false, 'nothing failed');
  });
});

describe('workflow runs named by red checks', () => {
  it('are each named once for a rerun', () => {
    const url = (run, job) => ({ url: `https://github.com/o/r/actions/runs/${run}/job/${job}` });
    assert.deepEqual(runIdsFromChecks([url(111, 1), url(111, 2), url(222, 3), { url: null }]), ['111', '222']);
  });

  it('are broken when they ended without a job, which no check in the rollup shows', () => {
    const run = (id, conclusion, path = 'w.yml') => ({ id, path, status: 'completed', conclusion });
    const names = (runs, jobs = 0, rollup = []) => brokenRuns({ runs, rollup, jobCount: () => jobs }).map(({ name }) => name);
    assert.deepEqual(names([run(1, 'startup_failure'), run(2, 'failure', 'x.yml')]), ['w.yml', 'x.yml']);
    assert.deepEqual(names([run(1, 'failure')], 3), [], 'its jobs failed, which the checks say');
    assert.deepEqual(names([run(1, 'failure'), run(2, 'success')]), [], 'a newer run of the workflow replaced it');
    assert.deepEqual(names([{ ...run(1, null), status: 'in_progress' }]), []);
  });
});
