import assert from 'node:assert/strict';
import { describe, it, test } from 'node:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { component, fakeWorld } from './fake-github.mjs';
import { MAIN_RUN_CHECKS, NO_FULL_RUN, describeMainRun, fullBrowserRunKind, mainHealthWarnings, redOnMain, startMacosRunIfDue, startWholeRunIfDue, unrunJobs, wholeRunDue } from './main-health.mjs';
import { createGithub } from './github-cli.mjs';
import { runPrLand } from '../../../landing/pr-land.mjs';
import { JOB_OF_OUTPUT, PLAN_JOB, idleJobsNotice } from '../../../ci/rust-impact.mjs';

/** A recorded job as `listRunJobs` reads it: a runner name and a counted step list, or neither. */
const job = (id, name, conclusion, steps) => ({ id, name, status: 'completed', conclusion, runner_name: steps > 0 ? `GitHub Actions ${id}` : conclusion === 'skipped' ? null : '', steps });

/**
 * Run 49533638613, main's push of e0088ff834: its plan reused a passing run of the tree, so every
 * Rust job was idle, and GitHub cancelled both macOS jobs with no runner after 15 minutes.
 */
const REUSED_PUSH_JOBS = [
  job(152504133779, 'Check Rust formatting', 'success', 6),
  job(152504134432, 'Audit Rust dependencies', 'success', 6),
  job(152504134600, PLAN_JOB, 'success', 5),
  job(152504136091, 'Verify unsigned Windows x64 beta', 'skipped', 0),
  job(152504376458, 'Test Rust on macOS', 'cancelled', 0),
  job(152504376493, 'Test portable Rust crates on Linux', 'success', 16),
  job(152504376518, 'Test Rust on Windows', 'success', 22),
  job(152504376529, 'Lint Rust on macOS', 'cancelled', 0),
  job(152504376545, 'Lint Rust on Windows', 'success', 13),
  job(152504376572, 'Compare the MCP program with the goldens on Windows', 'success', 17),
  job(152504379154, 'Every Rust crate', 'skipped', 0),
];
/** Run 49510006730, main's push of 7448ab937: its plan tested 24 crates; no runner took the macOS tests. */
const AFFECTED_PUSH_JOBS = [
  job(152422006186, 'Audit Rust dependencies', 'success', 6),
  job(152422006609, 'Check Rust formatting', 'success', 6),
  job(152422006670, PLAN_JOB, 'success', 5),
  job(152422008500, 'Verify unsigned Windows x64 beta', 'skipped', 0),
  job(152422347211, 'Lint Rust on macOS', 'success', 14),
  job(152422347248, 'Lint Rust on Windows', 'success', 13),
  job(152422347264, 'Compare the MCP program with the goldens on Windows', 'success', 17),
  job(152422347266, 'Test portable Rust crates on Linux', 'success', 16),
  job(152422347289, 'Test Rust on macOS', 'cancelled', 0),
  job(152422347291, 'Test Rust on Windows', 'success', 22),
  job(152422350186, 'Every Rust crate', 'skipped', 0),
];
/** The reused push above, had clippy failed on Windows beside the macOS jobs no runner took. */
const FAILED_AND_UNPLACED_JOBS = REUSED_PUSH_JOBS.map((row) => (row.name === 'Lint Rust on Windows' ? { ...row, conclusion: 'failure' } : row));
/** The message of the notice the plan job writes for these outputs. */
const idleMessage = (outputs) => idleJobsNotice(outputs).split('::')[2];
const REUSED_IDLE = idleMessage({});
const AFFECTED_IDLE = idleMessage(Object.fromEntries(Object.keys(JOB_OF_OUTPUT).map((output) => [output, output !== 'full'])));

describe('checks on main', () => {
  const now = Date.parse('2026-10-09T12:00:00Z');
  const [browser, acp, postMerge, windows] = MAIN_RUN_CHECKS;
  const CASES = [
    ['a green run from today says nothing', browser, { conclusion: 'success', createdAt: '2026-10-08T19:17:00Z', url: 'u' }, null],
    ['a red whole run names its day and link, and that a stable release of it cannot publish', browser, { conclusion: 'failure', createdAt: '2026-10-08T19:17:00Z', url: 'https://x/1' }, /whole browser run on main failed on 2026-10-08 \(https:\/\/x\/1\), with no failing spec annotated \(open the run\); merging continues, but a stable release of that commit cannot publish/],
    ['a green ACP check older than two days says upstream moves since then are unknown', acp, { conclusion: 'success', createdAt: '2026-10-05T19:17:00Z', url: 'u' }, /is from 2026-10-05/],
    ['a green whole run older than two days says screen defects since then are unknown', browser, { conclusion: 'success', createdAt: '2026-10-07T10:00:00Z', url: 'u' }, /the last whole browser run on main is from 2026-10-07; .*stable release cannot publish without a green whole run/],
    ['a green whole run inside two days says nothing', browser, { conclusion: 'success', createdAt: '2026-10-07T13:00:00Z', url: 'u' }, null],
    ['an unreadable run says nothing', browser, null, null],
    ['a red post-merge Checks run says main inherited the red', postMerge, { conclusion: 'failure', createdAt: '2026-10-09T10:00:00Z', url: 'https://x/3' }, /post-merge Checks run on main failed on 2026-10-09 \(https:\/\/x\/3\)/],
    ['an old green post-merge run is not a stall', postMerge, { conclusion: 'success', createdAt: '2026-10-01T10:00:00Z', url: 'u' }, null],
    ['a red Windows check says a release of that commit is refused', windows, { conclusion: 'failure', createdAt: '2026-10-09T10:00:00Z', url: 'https://x/4' }, /post-merge Windows x64 Beta Check on main failed on 2026-10-09 \(https:\/\/x\/4\); .*release of that commit is refused/],
    ['an old green Windows check is not a stall: it runs only for a Windows-relevant merge', windows, { conclusion: 'success', createdAt: '2026-10-01T10:00:00Z', url: 'u' }, null],
    ['a red ACP registry check names the command that shows what moved', acp, { conclusion: 'failure', createdAt: '2026-10-08T03:41:00Z', url: 'https://x/2' }, /post-merge ACP registry check on main failed on 2026-10-08 .*`pnpm acp:registry:check`/],
  ];
  for (const [name, check, run, expected] of CASES) {
    it(name, () => {
      const said = describeMainRun(check, run, now);
      if (expected === null) assert.equal(said, null);
      else assert.match(said, expected);
    });
  }

  it('reads the newest finished run of the named workflow and event and survives an unreadable answer', () => {
    const calls = [];
    const finished = { conclusion: 'failure', createdAt: '2026-10-08T19:17:00Z', url: 'u', event: 'push' };
    const github = createGithub('owner/repo', (args) => { calls.push(args); return JSON.stringify([finished]); });
    assert.deepEqual(github.readMainRun('acp-registry.yml', ['push']), finished);
    assert.match(calls[0].join(' '), /--workflow acp-registry\.yml --event push --branch main/);
    assert.equal(createGithub('owner/repo', () => undefined).readMainRun('acp-registry.yml', ['push']), null);
  });

  it('reads past a cancelled main push to the newest verdict', () => {
    const calls = [];
    const red = { conclusion: 'failure', createdAt: '2026-10-09T09:00:00Z', url: 'u', event: 'push' };
    const github = createGithub('owner/repo', (args) => {
      calls.push(args);
      return JSON.stringify([{ conclusion: '', event: 'push' }, { conclusion: 'cancelled', event: 'push' }, red]);
    });
    assert.deepEqual(github.readMainRun('checks.yml', ['push']), red);
    assert.ok(calls[0].includes('push'));
  });

  it('warns at landing for every red check on main, and a red browser run names its failing specs', () => {
    const red = (workflow) => ({ conclusion: 'failure', createdAt: '2026-09-26T03:00:00Z', url: `https://x/${workflow}` });
    const world = fakeWorld({ prs: [component(71)] });
    world.deps.gh.readMainRun = (workflow) => (workflow === 'e2e.yml'
      ? { ...red(workflow), failingSpecs: ['tests/e2e/a.spec.ts', 'tests/e2e/b/c.spec.ts'] }
      : red(workflow));
    runPrLand(['71'], world.io, () => world.deps);
    const warnings = world.out.filter((line) => line.startsWith('ERROR warning:'));
    for (const workflow of ['e2e.yml', 'acp-registry.yml', 'checks.yml', 'windows-beta-check.yml']) {
      assert.ok(warnings.some((line) => line.includes(`https://x/${workflow}`)), workflow);
    }
    const browser = warnings.find((line) => line.includes('https://x/e2e.yml'));
    assert.match(browser, /whole browser run on main failed on 2026-09-26 \(https:\/\/x\/e2e\.yml\): tests\/e2e\/a\.spec\.ts, tests\/e2e\/b\/c\.spec\.ts; merging continues/);
  });

  it('reads the post-merge Checks verdict from the push run, not a manual one', () => {
    const world = fakeWorld({ prs: [component(72)] });
    const asked = [];
    world.deps.gh.readMainRun = (workflow, events) => {
      asked.push(`${workflow}:${events.join('+')}`);
      return workflow === 'checks.yml' && events.join() === 'push'
        ? { conclusion: 'failure', createdAt: '2026-09-26T03:00:00Z', url: 'https://x/push-run' }
        : { conclusion: 'success', createdAt: new Date(world.deps.now()).toISOString(), url: 'u' };
    };
    runPrLand(['72'], world.io, () => world.deps);
    assert.ok(asked.includes('checks.yml:push'), asked.join(', '));
    assert.ok(world.out.some((line) => line.startsWith('ERROR warning:') && line.includes('https://x/push-run')));
  });

  it('reads the browser verdict from scheduled or dispatched runs with whole-run checks, and nothing else does', () => {
    const world = fakeWorld({ prs: [component(73)] });
    const asked = [];
    world.deps.gh.readMainRun = (workflow, events, options = {}) => {
      asked.push(`${workflow}:${events.join('+')}:${options.fullBrowser === true}`);
      return workflow === 'e2e.yml' && options.fullBrowser
        ? { conclusion: 'failure', createdAt: '2026-09-26T03:00:00Z', url: 'https://x/browser-push', failingSpecs: ['tests/e2e/a.spec.ts'] }
        : { conclusion: 'success', createdAt: new Date(world.deps.now()).toISOString(), url: 'u' };
    };
    const warnings = mainHealthWarnings(world.deps);
    assert.deepEqual(asked.sort(), ['acp-registry.yml:push:false', 'checks.yml:push:false', 'e2e.yml:schedule+workflow_dispatch:true', 'windows-beta-check.yml:push+schedule+workflow_dispatch:false', 'windows-beta-check.yml:push:false', 'windows-beta-check.yml:schedule+workflow_dispatch:false']);
    assert.ok(warnings.some((line) => line.includes('https://x/browser-push')));
  });

  it('reads the newest scheduled or dispatched run on main that really ran the whole suite, and the specs its failed jobs annotated', () => {
    const calls = [];
    const artifacts = {
      9: 'playwright-timings-smoke-1\nplaywright-timings-smoke-2\n', // a run that planned only a change
      8: '', // a green run whose shards executed nothing
      6: 'playwright-timings-full-1\nplaywright-report-shard-3\nplaywright-timings-full-3\n',
    };
    const github = createGithub('owner/repo', (args) => {
      calls.push(args);
      if (args[0] === 'run') {
        return JSON.stringify([
          { conclusion: '', createdAt: '2026-10-09T11:00:00Z', url: 'running', databaseId: 11, event: 'workflow_dispatch', headBranch: 'main' },
          { conclusion: 'cancelled', createdAt: '2026-10-09T10:30:00Z', url: 'cancelled', databaseId: 10, event: 'workflow_dispatch', headBranch: 'main' },
          { conclusion: 'failure', createdAt: '2026-10-09T10:00:00Z', url: 'partial', databaseId: 9, event: 'workflow_dispatch', headBranch: 'main' },
          { conclusion: 'failure', createdAt: '2026-10-09T09:30:00Z', url: 'pull-request', databaseId: 7, event: 'pull_request', headBranch: 'main' },
          { conclusion: 'success', createdAt: '2026-10-09T09:00:00Z', updatedAt: '2026-10-09T09:10:00Z', url: 'empty', databaseId: 8, event: 'workflow_dispatch', headBranch: 'main' },
          { conclusion: 'success', createdAt: '2026-10-09T08:50:00Z', updatedAt: '2026-10-09T08:50:45Z', url: 'reused', databaseId: 5, event: 'schedule', headBranch: 'main' },
          { conclusion: 'failure', createdAt: '2026-10-09T08:00:00Z', url: 'https://x/6', databaseId: 6, event: 'schedule', headBranch: 'main' },
        ]);
      }
      const artifact = /\/actions\/runs\/(\d+)\/artifacts/.exec(args[1]);
      if (artifact) return artifacts[artifact[1]];
      if (args[1].endsWith('/actions/runs/6/jobs?per_page=100')) return '41\n42\n';
      if (args[1].endsWith('/check-runs/41/annotations')) return 'tests/e2e/b.spec.ts\ntests/e2e/a.spec.ts\n';
      if (args[1].endsWith('/check-runs/42/annotations')) return 'tests/e2e/a.spec.ts\n../etc/passwd\n';
      return undefined;
    });
    assert.deepEqual(github.readMainRun('e2e.yml', ['schedule', 'workflow_dispatch'], { fullBrowser: true }), {
      conclusion: 'failure', createdAt: '2026-10-09T08:00:00Z', url: 'https://x/6',
      failingSpecs: ['tests/e2e/a.spec.ts', 'tests/e2e/b.spec.ts'],
    });
    const listed = calls[0].join(' ');
    assert.match(listed, /--workflow e2e\.yml --limit 100 --json \S*headBranch/);
    assert.ok(!calls.some((args) => /\/runs\/7\//.test(args[1] ?? '')), 'a run of another event is never read');
    assert.ok(calls.some((args) => args.includes('.[] | select(.title == "failing spec") | .path')));
    assert.equal(createGithub('owner/repo', () => undefined).readMainRun('e2e.yml', ['schedule', 'workflow_dispatch'], { fullBrowser: true }), null);
    assert.ok(!calls.some((args) => /\/runs\/5\//.test(args[1] ?? '')), 'a 45-second reused push costs no artifact read');
  });

  it('trusts a release-tag whole run by its title after its artifacts expired, over an older red run', () => {
    const calls = [];
    const github = createGithub('owner/repo', (args) => {
      calls.push(args);
      if (args[0] === 'run') {
        return JSON.stringify([
          { conclusion: 'failure', createdAt: '2026-12-11T09:00:00Z', url: 'feature', databaseId: 4, event: 'workflow_dispatch', headBranch: 'fix/a', displayTitle: 'Browser suite: whole run' },
          { conclusion: 'failure', createdAt: '2026-12-11T08:00:00Z', url: 'tag-like-branch', databaseId: 5, event: 'workflow_dispatch', headBranch: 'v2.11.0-experiment', displayTitle: 'Browser suite: whole run' },
          { conclusion: 'success', createdAt: '2026-12-10T21:23:00Z', updatedAt: '2026-12-10T21:40:00Z', url: 'https://x/tag', databaseId: 3, event: 'workflow_dispatch', headBranch: 'v2.10.14', displayTitle: 'Browser suite: whole run' },
          { conclusion: 'failure', createdAt: '2026-12-10T16:44:00Z', url: 'https://x/old-red', databaseId: 2, event: 'workflow_dispatch', headBranch: 'main', displayTitle: 'Browser suite: whole run' },
        ]);
      }
      if (/\/artifacts/.test(args[1] ?? '')) return '';
      return undefined;
    });
    assert.deepEqual(github.readMainRun('e2e.yml', ['workflow_dispatch'], { fullBrowser: true }), {
      conclusion: 'success', createdAt: '2026-12-10T21:23:00Z', url: 'https://x/tag',
    });
    assert.ok(!calls.some((args) => /\/artifacts/.test(args[1] ?? '')), 'a titled whole run needs no artifact read');
  });

  it('says so when main has browser runs but none of them ran the whole suite, instead of looking green', () => {
    const github = createGithub('owner/repo', (args) => {
      if (args[0] === 'run') {
        return JSON.stringify([
          { conclusion: 'cancelled', createdAt: '2026-10-09T10:30:00Z', url: 'cancelled', databaseId: 10, event: 'workflow_dispatch', headBranch: 'main' },
          { conclusion: 'success', createdAt: '2026-10-09T10:00:00Z', updatedAt: '2026-10-09T10:00:45Z', url: 'https://x/reused', databaseId: 9, event: 'workflow_dispatch', headBranch: 'main' },
          { conclusion: 'success', createdAt: '2026-10-09T09:00:00Z', updatedAt: '2026-10-09T09:06:00Z', url: 'https://x/partial', databaseId: 8, event: 'workflow_dispatch', headBranch: 'main' },
        ]);
      }
      if (/\/actions\/runs\/8\/artifacts/.test(args[1])) return 'playwright-timings-smoke-1\n';
      return undefined;
    });
    const verdict = github.readMainRun('e2e.yml', ['schedule', 'workflow_dispatch'], { fullBrowser: true });
    assert.deepEqual(verdict, { conclusion: NO_FULL_RUN, createdAt: '2026-10-09T10:00:00Z', url: 'https://x/reused', examined: 2 });
    const [browser] = MAIN_RUN_CHECKS;
    assert.equal(
      describeMainRun(browser, verdict, Date.parse('2026-10-09T12:00:00Z')),
      "main's latest 2 browser suite runs did not run the whole suite (newest: https://x/reused), so a red spec would not show here",
    );
    assert.equal(createGithub('owner/repo', (args) => (args[0] === 'run' ? '[]' : undefined)).readMainRun('e2e.yml', ['schedule', 'workflow_dispatch'], { fullBrowser: true }), null, 'no browser run yet is not a finding');
  });

  it('counts a run as full only by what its shards uploaded', () => {
    assert.equal(fullBrowserRunKind('success', ['playwright-timings-full-2', 'x']), 'full');
    assert.equal(fullBrowserRunKind('failure', ['playwright-timings-smoke-1']), 'partial');
    assert.equal(fullBrowserRunKind('success', ['playwright-timings-targeted-1']), 'partial');
    assert.equal(fullBrowserRunKind('success', ['playwright-timings-3']), 'partial', 'a push from before the mode was named');
    assert.equal(fullBrowserRunKind('success', []), 'empty', 'a reused push that ran nothing proves nothing');
    assert.equal(fullBrowserRunKind('failure', []), 'full', 'red before any spec ran is still red');
  });

  it('names only workflows that run on the events it reads', () => {
    for (const { workflow, events } of MAIN_RUN_CHECKS) {
      assert.ok(events.length > 0, workflow);
      for (const event of events) {
        assert.match(readFileSync(join('.github/workflows', workflow), 'utf8'), new RegExp(`^ {2}${event}:`, 'm'), `${workflow} ${event}`);
      }
    }
  });
});

describe('a post-merge run whose red is jobs no runner took', () => {
  const now = Date.parse('2026-12-15T13:00:00Z');
  const windows = MAIN_RUN_CHECKS.find((check) => check.workflow === 'windows-beta-check.yml');
  const red = (databaseId) => ({ conclusion: 'failure', createdAt: '2026-12-15T11:52:15Z', url: `https://x/${databaseId}`, databaseId, event: 'push' });

  it('names the jobs no runner took that had something to check', () => {
    assert.deepEqual(unrunJobs({ jobs: AFFECTED_PUSH_JOBS, idleJobs: ['Every Rust crate'] }), ['Test Rust on macOS']);
  });

  it('counts nothing as unchecked when the plan left every such job idle', () => {
    assert.deepEqual(unrunJobs({ jobs: REUSED_PUSH_JOBS, idleJobs: Object.values(JOB_OF_OUTPUT) }), []);
  });

  it('counts every job no runner took as unrun when the plan says nothing', () => {
    assert.deepEqual(unrunJobs({ jobs: REUSED_PUSH_JOBS }), ['Test Rust on macOS', 'Lint Rust on macOS']);
  });

  it('keeps the run red when a job that ran failed', () => {
    assert.equal(unrunJobs({ jobs: FAILED_AND_UNPLACED_JOBS, idleJobs: Object.values(JOB_OF_OUTPUT) }), null);
    assert.equal(unrunJobs({ jobs: [] }), null, 'no job explains the red');
  });

  it('says a planned job never ran and how to rerun it, and nothing for idle ones', () => {
    const said = describeMainRun(windows, { ...red(49510006730), unrunJobs: ['Test Rust on macOS'] }, now);
    assert.equal(said, 'the post-merge Windows x64 Beta Check on main did not run Test Rust on macOS on 2026-12-15 (https://x/49510006730): no runner took it, so nothing there passed or failed; rerun it with `gh run rerun 49510006730 --failed`');
    assert.equal(describeMainRun(windows, { ...red(49533638613), unrunJobs: [] }, now), null);
    assert.match(describeMainRun(windows, red(49533638613), now), /failed on 2026-12-15 .*are red on main/, 'a run whose jobs were not read stays red');
  });

  /** `gh` for one red push run: its jobs, and the plan job's idle notice when `idle` is given. */
  const github = (runId, jobs, idle) => {
    const calls = [];
    const gh = createGithub('owner/repo', (args) => {
      calls.push(args.join(' '));
      if (args[0] === 'run') return JSON.stringify([{ conclusion: '', event: 'push' }, red(runId)]);
      if (args[1] === `repos/owner/repo/actions/runs/${runId}/jobs?filter=latest&per_page=100`) return JSON.stringify(jobs);
      const plan = jobs.find(({ name }) => name === PLAN_JOB);
      if (args[1] === `repos/owner/repo/check-runs/${plan.id}/annotations`) return JSON.stringify(idle === undefined ? [] : [idle]);
      return undefined;
    });
    const health = (planJob) => describeMainRun(windows, gh.readMainRun('windows-beta-check.yml', ['push'], { planJob }), now);
    return { calls, health };
  };

  it('stays quiet for a reused push whose only red is idle macOS jobs no runner took', () => {
    const { calls, health } = github(49533638613, REUSED_PUSH_JOBS, REUSED_IDLE);
    assert.equal(health(windows.planJob), null);
    assert.ok(calls.some((call) => call.includes('check-runs/152504134600/annotations')), 'the plan job notice was read');
  });

  it('names the planned macOS test no runner took on a push that tested crates', () => {
    assert.match(github(49510006730, AFFECTED_PUSH_JOBS, AFFECTED_IDLE).health(windows.planJob), /did not run Test Rust on macOS on 2026-12-15 .*`gh run rerun 49510006730 --failed`$/);
  });

  it('counts every macOS job no runner took as unrun on a run whose plan wrote no notice', () => {
    assert.match(github(49533638613, REUSED_PUSH_JOBS).health(windows.planJob), /did not run Test Rust on macOS, Lint Rust on macOS on 2026-12-15 .*rerun them with/);
  });

  it('reports a run with a failed job as red and reads no notice', () => {
    const { calls, health } = github(49533638613, FAILED_AND_UNPLACED_JOBS, REUSED_IDLE);
    assert.match(health(windows.planJob), /failed on 2026-12-15 .*are red on main/);
    assert.ok(!calls.some((call) => call.includes('/annotations')));
  });
});

describe('what holds every merge', () => {
  const AGGREGATE = { id: 9, name: 'Required checks', status: 'completed', conclusion: 'failure', runner_name: 'r', steps: 1, stopped_steps: ['Require every lane'] };
  const failed = (name) => ({ id: 8, name, status: 'completed', conclusion: 'failure', runner_name: 'r', steps: 9, stopped_steps: ['Run the tests'] });
  const at = (minute) => `2026-12-24T10:${String(minute).padStart(2, '0')}:00Z`;
  /** A push run created at minute `from` and last changed at `to`. */
  const row = (databaseId, conclusion, from = databaseId * 5, to = from + 4, attempt = 1) => ({ databaseId, conclusion, createdAt: at(from), updatedAt: at(to), attempt, url: `https://x/${databaseId}`, event: 'push' });
  const onAttempt = (run_attempt, completed, listed) => ({ ...listed, run_attempt, completed_at: at(completed) });
  /** `redOnMain` over these Checks pushes, newest first, with a green Windows workflow; `jobs` by run id, or for every run. */
  const read = (rows, jobs, { annotations = {} } = {}) => redOnMain({
    gh: createGithub('owner/repo', (args) => {
      if (args[0] === 'run') return JSON.stringify(args.includes('checks.yml') ? rows : [row(1, 'success')]);
      const [, kind, id] = /\/(runs|check-runs)\/(\d+)\/(?:jobs|annotations)/.exec(args[1]);
      if (kind === 'check-runs') return JSON.stringify(annotations[id] ?? []);
      const listed = Array.isArray(jobs) || jobs === null ? jobs : jobs[id] ?? null;
      const newest = Math.max(...(listed ?? []).map((job) => job.run_attempt ?? 1));
      return JSON.stringify(/filter=all/.test(args[1]) ? listed : listed?.filter((job) => (job.run_attempt ?? 1) === newest) ?? null);
    }),
  });
  const holds = (...input) => read(...input).red.map(({ databaseId, failedJobs }) => [databaseId, ...failedJobs]);

  it('is a finished push run, with the lanes that failed and not the aggregate over them', () => {
    const { red, unread, green } = read([row(7, ''), row(5, 'failure'), row(4, 'success')], [failed('MCP'), AGGREGATE]);
    assert.deepEqual(red.map(({ name, url, failedJobs }) => [name, url, failedJobs]), [['post-merge Checks run', 'https://x/5', ['MCP']]]);
    assert.deepEqual([unread, green], [[], false]);
    assert.equal(read([row(4, 'success')], []).green, true);
  });

  it('is lifted by a green push run created after it ended, and by none created before, however new', () => {
    const red = row(3, 'failure', 10, 20);
    assert.deepEqual(holds([row(4, 'success', 21), red], [failed('MCP')]), []);
    assert.deepEqual(holds([row(5, 'success', 19), row(4, 'success', 11), red], [failed('MCP')]), [[3, 'MCP']], 'both may have planned their own difference alone');
  });

  it('stays red while it is run again, though an older run is green, and while the rerun has no better end', () => {
    const jobs = [onAttempt(1, 20, failed('MCP')), onAttempt(1, 20, AGGREGATE)];
    const queued = { ...onAttempt(2, 0, failed('MCP')), status: 'queued', conclusion: null };
    const { red } = read([row(3, '', 10, 30, 2), row(2, 'success', 5)], [...jobs, queued]);
    assert.deepEqual(red.map(({ databaseId, failedJobs, rerunning }) => [databaseId, failedJobs, rerunning]), [[3, ['MCP'], true]]);
    const untaken = onAttempt(2, 40, job(8, 'MCP', 'cancelled', 0));
    assert.deepEqual(holds([row(3, 'failure', 10, 40, 2)], [...jobs, untaken]), [[3, 'MCP']], 'no runner took its rerun');
    assert.deepEqual(holds([row(3, 'success', 10, 40, 2)], jobs), [], 'its own rerun passed');
    assert.deepEqual(holds([row(3, '', 10, 30, 2), row(2, 'success', 5)], [onAttempt(1, 20, job(8, 'MCP', 'cancelled', 0)), queued]), [], 'it was red only for want of a runner');
  });

  it('does not come back when its rerun fails after a repair landed', () => {
    const jobs = [onAttempt(1, 20, failed('MCP')), onAttempt(2, 40, failed('MCP'))];
    for (const conclusion of ['failure', '']) assert.deepEqual(holds([row(4, 'success', 25), row(3, conclusion, 10, 40, 2)], jobs), []);
    assert.deepEqual(holds([row(4, 'success', 19), row(3, 'failure', 10, 40, 2)], jobs), [[3, 'MCP']]);
  });

  it('is a run cut off by a time limit, or cancelled after a job failed, but not one a person cancelled', () => {
    const rows = [row(3, 'cancelled'), row(2, 'success')];
    const cut = { ...job(8, 'Lint Rust on Windows', 'cancelled', 9), stopped_steps: ['Lint'] };
    assert.deepEqual(holds(rows, [cut]), [[3, 'Lint Rust on Windows']]);
    const byPerson = { annotations: { 8: ['The run was canceled by @someone.', 'The operation was canceled.'] } };
    assert.deepEqual(holds(rows, [cut], byPerson), []);
    assert.deepEqual(holds(rows, [cut, { ...failed('MCP'), id: 7 }], byPerson), [[3, 'MCP']]);
    assert.deepEqual(read([rows[0]], [cut], byPerson), { red: [], unread: ['post-merge Checks run'], green: false });
  });

  it('is not a run red only for want of a runner, though what reads its jobs failed for it', () => {
    const untaken = (name) => job(8, name, 'cancelled', 0);
    const noPlan = { ...failed('MCP'), stopped_steps: ['Require impact plan'] };
    for (const jobs of [[untaken('MCP'), AGGREGATE], [untaken('Check impact plan'), noPlan, AGGREGATE]]) {
      assert.deepEqual(read([row(5, 'failure')], jobs), { red: [], unread: [], green: false });
    }
    assert.deepEqual(holds([row(5, 'failure')], [untaken('MCP'), failed('Unit'), AGGREGATE]), [[5, 'Unit']]);
  });

  it('is a run GitHub could not start, and is unread while the runs or their jobs cannot be read', () => {
    assert.deepEqual(holds([row(5, 'startup_failure')], []), [[5]]);
    for (const conclusion of ['failure', 'cancelled']) assert.deepEqual(read([row(5, conclusion), row(4, 'success')], null).unread, ['post-merge Checks run']);
    assert.deepEqual(read([row(5, '')], []).unread, ['post-merge Checks run']);
  });
});

test('a landing starts a whole browser run only when none is in flight and the newest is a day old', () => {
  const now = Date.parse('2026-12-18T12:00:00Z');
  assert.equal(wholeRunDue({ newest: null, inFlight: false, nowMs: now }), true);
  assert.equal(wholeRunDue({ newest: { createdAt: '2026-12-17T11:59:00Z' }, inFlight: false, nowMs: now }), true);
  assert.equal(wholeRunDue({ newest: { createdAt: '2026-12-17T13:00:00Z' }, inFlight: false, nowMs: now }), false);
  assert.equal(wholeRunDue({ newest: null, inFlight: true, nowMs: now }), false);
});

test('an unreadable run list starts nothing, and a due run is dispatched once', () => {
  const started = [];
  const deps = (inFlight) => ({
    now: () => Date.parse('2026-12-18T12:00:00Z'),
    log: () => {},
    gh: { wholeBrowserRunInFlight: () => inFlight, readMainRun: () => null, startWholeBrowserRun: () => started.push('e2e') > 0 },
  });
  assert.equal(startWholeRunIfDue(deps(null)), false);
  assert.equal(startWholeRunIfDue(deps(true)), false);
  assert.equal(startWholeRunIfDue(deps(false)), true);
  assert.deepEqual(started, ['e2e']);
});

describe('a merge whose macOS jobs did not pass', () => {
  const at = (minute) => `2026-12-24T${String(6 + Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}:00Z`;
  const run = (databaseId, event, conclusion, minute) => ({ conclusion, createdAt: at(minute), updatedAt: at(minute + 10), url: `https://x/${databaseId}`, databaseId, event });
  const macos = (conclusion, steps) => [job(1, 'Test Rust on macOS', conclusion, steps), job(2, 'Lint Rust on macOS', 'success', 9), job(3, 'Test Rust on Windows', 'success', 9)];
  /** What main:health says of these Windows runs, newest first; `jobs` by run id, a run without any being unreadable. */
  const said = (rows, jobs) => {
    const gh = createGithub('owner/repo', (args) => {
      if (args[0] !== 'run') return JSON.stringify(jobs[/runs\/(\d+)\/jobs/.exec(args[1])?.[1]] ?? null);
      if (!args.includes('windows-beta-check.yml')) return undefined;
      const event = args.includes('--event') ? args[args.indexOf('--event') + 1] : null;
      return JSON.stringify(rows.filter((row) => !event || row.event === event));
    });
    return mainHealthWarnings({ gh, now: () => Date.parse(at(150)) }).filter((line) => line.includes('https://x/'));
  };

  it('is named behind later green pushes, failed or never run, with what settles it', () => {
    const rows = [run(4, 'push', 'success', 90), run(3, 'push', 'success', 60), run(2, 'push', 'failure', 30)];
    const [failed, ...rest] = said(rows, { 2: macos('failure', 9) });
    assert.match(failed, /^the macOS part of a merge on main failed on 2026-12-24 \(https:\/\/x\/2\); no run of every Rust crate has passed since/);
    assert.deepEqual(rest, []);
    assert.match(said(rows, { 2: macos('cancelled', 0) })[0], /did not run Test Rust on macOS on 2026-12-24 .*no runner took it.*`gh run rerun 2 --failed`/);
  });

  it('is settled by a later run of every crate that passed, and by no earlier or red one', () => {
    const push = run(2, 'push', 'failure', 30);
    const green = run(9, 'push', 'success', 120);
    for (const event of ['schedule', 'workflow_dispatch']) {
      assert.deepEqual(said([green, run(5, event, 'success', 90), push], { 2: macos('failure', 9) }), [], event);
    }
    assert.equal(said([green, push, run(1, 'schedule', 'success', 10)], { 2: macos('failure', 9) }).length, 1);
    assert.ok(said([green, run(5, 'schedule', 'failure', 90), push], { 2: macos('failure', 9), 5: macos('failure', 9) }).some((line) => line.includes('https://x/2')));
  });

  it('passes over a push red on another system alone, and is named once when it is the newest push', () => {
    const windowsOnly = [job(1, 'Test Rust on macOS', 'skipped', 0), job(3, 'Test Rust on Windows', 'failure', 9)];
    const rows = [run(4, 'push', 'success', 90), run(3, 'push', 'failure', 60), run(2, 'push', 'failure', 30)];
    assert.match(said(rows, { 3: windowsOnly, 2: macos('failure', 9) })[0], /https:\/\/x\/2/);
    assert.equal(said([run(2, 'push', 'failure', 30)], { 2: macos('failure', 9) }).length, 1);
  });

  it('is not guessed at when the run\'s jobs cannot be read', () => {
    assert.deepEqual(said([run(4, 'push', 'success', 90), run(2, 'push', 'failure', 30)], {}), []);
  });
});

describe("main's macOS verdict", () => {
  const now = Date.parse('2026-12-24T12:00:00Z');
  const macos = MAIN_RUN_CHECKS.find((check) => check.macosRun);

  it('is read past the pushes between two hourly runs, and a red one is named', () => {
    const calls = [];
    const pushes = Array.from({ length: 30 }, (_, index) => ({ conclusion: 'success', createdAt: '2026-12-24T11:50:00Z', url: 'push', databaseId: 100 + index, event: 'push' }));
    const github = createGithub('owner/repo', (args) => {
      calls.push(args);
      if (args[0] === 'run') return JSON.stringify([...pushes, { conclusion: 'failure', createdAt: '2026-12-24T11:23:00Z', url: 'https://x/hourly', databaseId: 9, event: 'schedule' }]);
      return undefined;
    });
    const run = github.readMainRun(macos.workflow, macos.events, { planJob: macos.planJob });
    assert.match(describeMainRun(macos, run, now), /^the hourly macOS Rust run on main failed on 2026-12-24 \(https:\/\/x\/hourly\); main is red on macOS/);
    assert.equal(calls[0][calls[0].indexOf('--limit') + 1], '100');
  });

  it('is called unknown after six hours without a run, not after five', () => {
    const at = (createdAt) => describeMainRun(macos, { conclusion: 'success', createdAt, url: 'u' }, now);
    assert.equal(at('2026-12-24T07:00:00Z'), null);
    assert.match(at('2026-12-24T05:00:00Z'), /a macOS defect merged since then is unknown/);
  });

  it('names a run whose job hit its time limit as red, and passes over one that only gave way', () => {
    const cutOff = { conclusion: 'cancelled', createdAt: '2026-12-24T11:23:00Z', url: 'https://x/cut', databaseId: 9, event: 'schedule' };
    const older = { conclusion: 'success', createdAt: '2026-12-24T10:23:00Z', url: 'https://x/green', databaseId: 8, event: 'schedule' };
    const read = (jobs) => createGithub('owner/repo', (args) => (args[0] === 'run' ? JSON.stringify([cutOff, older]) : JSON.stringify(jobs)))
      .readMainRun(macos.workflow, macos.events, { macosRun: true });
    assert.match(describeMainRun(macos, read([job(1, 'Test Rust on macOS', 'cancelled', 14)]), now), /failed on 2026-12-24 \(https:\/\/x\/cut\)/);
    assert.equal(read([job(1, 'Test Rust on macOS', 'cancelled', 0)]).url, 'https://x/green');
    assert.equal(read([]).url, 'https://x/green');
  });

  it('is said to be missing when no such run is listed, and nothing is said when the list is unreadable', () => {
    const read = (out) => createGithub('owner/repo', () => out).readMainRun(macos.workflow, macos.events, { macosRun: true });
    assert.match(describeMainRun(macos, read('[]'), now), /^no hourly macOS Rust run is among main's latest runs, so what macOS makes of main is unknown/);
    assert.equal(describeMainRun(macos, read(undefined), now), null);
  });

  it('is asked for by a landing when no run started for six hours, however the last one ended', () => {
    const started = (startedAt) => {
      let count = 0;
      startMacosRunIfDue({ now: () => now, log: () => {}, gh: { newestMacosRunStart: () => startedAt, startMacosRun: () => { count += 1; return true; } } });
      return count;
    };
    assert.equal(started(Date.parse('2026-12-24T05:59:00Z')), 1);
    assert.equal(started(0), 1, 'none is listed');
    assert.equal(started(Date.parse('2026-12-24T07:00:00Z')), 0);
    assert.equal(started(null), 0, 'an unreadable list starts nothing');
  });

  it('reads the newest start of either event, whatever it concluded', () => {
    const start = (rows) => createGithub('owner/repo', (args) => rows[args[args.indexOf('--event') + 1]]).newestMacosRunStart();
    const row = (createdAt) => JSON.stringify([{ createdAt }]);
    assert.equal(start({ schedule: row('2026-12-24T03:00:00Z'), workflow_dispatch: row('2026-12-24T09:00:00Z') }), Date.parse('2026-12-24T09:00:00Z'));
    assert.equal(start({ schedule: '[]', workflow_dispatch: '[]' }), 0);
    assert.equal(start({ schedule: '[]', workflow_dispatch: undefined }), null);
  });
});
