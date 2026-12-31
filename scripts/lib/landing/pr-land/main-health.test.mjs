import assert from 'node:assert/strict';
import { describe, it, test } from 'node:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { PORTABLE_JOB, WHOLE_RUN_JOBS } from '../../../desktop/whole-rust-run.mjs';
import { component, fakeWorld } from './fake-github.mjs';
import { MAIN_RUN_CHECKS, NO_FULL_RUN, describeMainRun, fullBrowserRunKind, mainHealthWarnings, redOnMain, startWholeRunIfDue, startWholeRustRunIfDue, unrunJobs, wholeRunDue } from './main-health.mjs';
import { createGithub } from './github-cli.mjs';
import { runPrLand } from '../../../landing/pr-land.mjs';

/** A recorded job as `listRunJobs` reads it: a runner name and a counted step list, or neither. */
const job = (id, name, conclusion, steps) => ({ id, name, status: 'completed', conclusion, runner_name: steps > 0 ? `GitHub Actions ${id}` : conclusion === 'skipped' ? null : '', steps });

describe('checks on main', () => {
  const now = Date.parse('2026-10-09T12:00:00Z');
  const [browser, postMerge, rust] = MAIN_RUN_CHECKS;
  const CASES = [
    ['a green run from today says nothing', browser, { conclusion: 'success', createdAt: '2026-10-08T19:17:00Z', url: 'u' }, null],
    ['a red whole run names its day and link, and that a stable release of it cannot publish', browser, { conclusion: 'failure', createdAt: '2026-10-08T19:17:00Z', url: 'https://x/1' }, /whole browser run on main failed on 2026-10-08 \(https:\/\/x\/1\), with no failing spec annotated \(open the run\); merging continues, but a stable release of that commit cannot publish/],
    ['a green whole run older than two days says screen defects since then are unknown', browser, { conclusion: 'success', createdAt: '2026-10-07T10:00:00Z', url: 'u' }, /the last whole browser run on main is from 2026-10-07; .*stable release cannot publish without a green whole run/],
    ['a green whole run inside two days says nothing', browser, { conclusion: 'success', createdAt: '2026-10-07T13:00:00Z', url: 'u' }, null],
    ['an unreadable run says nothing', browser, null, null],
    ['a red post-merge Checks run says main inherited the red', postMerge, { conclusion: 'failure', createdAt: '2026-10-09T10:00:00Z', url: 'https://x/3' }, /post-merge Checks run on main failed on 2026-10-09 \(https:\/\/x\/3\)/],
    ['an old green post-merge run is not a stall', postMerge, { conclusion: 'success', createdAt: '2026-10-01T10:00:00Z', url: 'u' }, null],
    ['a red Rust run of a merge says nothing merges until it is repaired', rust, { conclusion: 'failure', createdAt: '2026-10-09T10:00:00Z', url: 'https://x/4' }, /post-merge Rust run on main failed on 2026-10-09 \(https:\/\/x\/4\); nothing merges until it is repaired/],
    ['an old green Rust run is not a stall: main may not have moved', rust, { conclusion: 'success', createdAt: '2026-10-01T10:00:00Z', url: 'u' }, null],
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
    const finished = { conclusion: 'failure', createdAt: '2026-10-08T19:17:00Z', url: 'u', event: 'repository_dispatch' };
    const github = createGithub('owner/repo', (args) => { calls.push(args); return JSON.stringify([finished]); });
    assert.deepEqual(github.readMainRun('checks.yml', ['repository_dispatch']), finished);
    assert.match(calls[0].join(' '), /--workflow checks\.yml --event repository_dispatch --branch main/);
    assert.equal(createGithub('owner/repo', () => undefined).readMainRun('checks.yml', ['repository_dispatch']), null);
  });

  it('reads past a cancelled run of main to the newest verdict', () => {
    const calls = [];
    const red = { conclusion: 'failure', createdAt: '2026-10-09T09:00:00Z', url: 'u', event: 'repository_dispatch' };
    const github = createGithub('owner/repo', (args) => {
      calls.push(args);
      return JSON.stringify([{ conclusion: '', event: 'repository_dispatch' }, { conclusion: 'cancelled', event: 'repository_dispatch' }, red]);
    });
    assert.deepEqual(github.readMainRun('checks.yml', ['repository_dispatch']), red);
    assert.ok(calls[0].includes('repository_dispatch'));
  });

  it('warns at landing for every red check on main, and a red browser run names its failing specs', () => {
    const red = (workflow) => ({ conclusion: 'failure', createdAt: '2026-09-26T03:00:00Z', url: `https://x/${workflow}` });
    const world = fakeWorld({ prs: [component(71)] });
    world.deps.gh.readMainRun = (workflow) => (workflow === 'e2e.yml'
      ? { ...red(workflow), failingSpecs: ['tests/e2e/a.spec.ts', 'tests/e2e/b/c.spec.ts'] }
      : red(workflow));
    runPrLand(['71'], world.io, () => world.deps);
    const warnings = world.out.filter((line) => line.startsWith('ERROR warning:'));
    for (const workflow of ['e2e.yml', 'checks.yml', 'windows-beta-check.yml']) {
      assert.ok(warnings.some((line) => line.includes(`https://x/${workflow}`)), workflow);
    }
    const browser = warnings.find((line) => line.includes('https://x/e2e.yml'));
    assert.match(browser, /whole browser run on main failed on 2026-09-26 \(https:\/\/x\/e2e\.yml\): tests\/e2e\/a\.spec\.ts, tests\/e2e\/b\/c\.spec\.ts; merging continues/);
  });

  it("reads the post-merge Checks verdict from main's own run, not a manual one", () => {
    const world = fakeWorld({ prs: [component(72)] });
    const asked = [];
    world.deps.gh.readMainRun = (workflow, events) => {
      asked.push(`${workflow}:${events.join('+')}`);
      return workflow === 'checks.yml' && events.join() === 'repository_dispatch'
        ? { conclusion: 'failure', createdAt: '2026-09-26T03:00:00Z', url: 'https://x/push-run' }
        : { conclusion: 'success', createdAt: new Date(world.deps.now()).toISOString(), url: 'u' };
    };
    runPrLand(['72'], world.io, () => world.deps);
    assert.ok(asked.includes('checks.yml:repository_dispatch'), asked.join(', '));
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
    assert.deepEqual(asked.sort(), ['checks.yml:repository_dispatch:false', 'codeql.yml:schedule+workflow_dispatch:false', 'dependency-audit.yml:repository_dispatch:false', 'deploy-pages.yml:repository_dispatch+workflow_dispatch:false', 'e2e.yml:schedule+workflow_dispatch:true', 'windows-beta-check.yml:repository_dispatch:false', 'windows-beta-check.yml:schedule+workflow_dispatch:false']);
    assert.ok(warnings.some((line) => line.includes('https://x/browser-push')));
  });

  it('says that no CodeQL scan ran, or none for two days, since no pull request shows one', () => {
    const scan = MAIN_RUN_CHECKS.find((check) => check.workflow === 'codeql.yml');
    const now = Date.parse('2026-12-28T12:00:00Z');
    const said = (rows) => describeMainRun(scan, createGithub('owner/repo', () => JSON.stringify(rows)).readMainRun(scan.workflow, scan.events), now);
    const ran = (createdAt) => [{ conclusion: 'success', createdAt, updatedAt: createdAt, attempt: 1, url: 'u', databaseId: 1, event: 'schedule', headSha: 'a' }];
    assert.match(said([]), /^no daily CodeQL scan is among main's latest runs, so weaknesses in the workflow files are unknown/);
    assert.match(said(ran('2026-12-25T18:43:00Z')), /a weakness in a workflow file merged since then is unknown/);
    assert.equal(said(ran('2026-12-27T18:43:00Z')), null);
  });

  it('names a failed audit or website deploy, whose mail reaches nobody since a bot starts them', () => {
    const world = fakeWorld();
    world.deps.gh.readMainRun = (workflow) => ({ conclusion: /audit|pages/.test(workflow) ? 'failure' : 'success', createdAt: new Date(world.deps.now()).toISOString(), url: `https://x/${workflow}` });
    const warnings = mainHealthWarnings(world.deps);
    assert.equal(warnings.length, 2);
    assert.match(warnings[0], /^the hourly dependency audit on main failed on 2026-09-26 \(https:\/\/x\/dependency-audit\.yml\); merging continues/);
    assert.match(warnings[1], /^the website deploy on main failed on 2026-09-26 \(https:\/\/x\/deploy-pages\.yml\); merging continues/);
    assert.deepEqual([redOnMain(world.deps).red, redOnMain(world.deps).unread], [[], []]);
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
      conclusion: 'failure', createdAt: '2026-10-09T08:00:00Z', url: 'https://x/6', redSince: '2026-10-09T08:00:00Z',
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

describe('a red whose jobs no runner took', () => {
  const untaken = [job(1, 'Test Rust on Windows', 'success', 14), job(2, 'Lint Rust on macOS', 'cancelled', 0), job(3, 'Test Rust on macOS', 'cancelled', 0)];

  it('names them, and stays red when a job that ran failed or none explains it', () => {
    assert.deepEqual(unrunJobs({ jobs: untaken }), ['Lint Rust on macOS', 'Test Rust on macOS']);
    assert.equal(unrunJobs({ jobs: [job(1, 'Test Rust on Windows', 'failure', 14), ...untaken.slice(1)] }), null);
    assert.equal(unrunJobs({ jobs: [] }), null, 'no job explains the red');
  });
});

describe('what holds every merge', () => {
  const AGGREGATE = { id: 9, name: 'Required checks', status: 'completed', conclusion: 'failure', runner_name: 'r', steps: 1, stopped_steps: ['Require every machine'] };
  const failed = (name) => ({ id: 8, name, status: 'completed', conclusion: 'failure', runner_name: 'r', steps: 9, stopped_steps: ['Run the tests'] });
  const at = (minute) => `2026-12-24T10:${String(minute).padStart(2, '0')}:00Z`;
  /** A run of main created at minute `from` and last changed at `to`. */
  const row = (databaseId, conclusion, from = databaseId * 5, to = from + 4, attempt = 1) => ({ databaseId, conclusion, createdAt: at(from), updatedAt: at(to), attempt, url: `https://x/${databaseId}`, event: 'repository_dispatch', headSha: String(databaseId).padStart(40, '0') });
  const onAttempt = (run_attempt, completed, listed) => ({ ...listed, run_attempt, completed_at: at(completed) });
  /** `redOnMain` over these Checks runs, newest first, with a green Windows workflow; `jobs` by run id, or for every run. */
  const read = (rows, jobs, { annotations = {}, contained = true } = {}) => redOnMain({
    gh: createGithub('owner/repo', (args) => {
      if (args[0] === 'run') return JSON.stringify(args.includes('checks.yml') ? rows : [row(4, 'success')]);
      const compared = /\/compare\/(\d{40})\.\.\.(\d{40})\?/.exec(args[1]);
      if (compared) return contained ? JSON.stringify({ status: compared[1] < compared[2] ? 'ahead' : 'behind' }) : undefined;
      const [, kind, id] = /\/(runs|check-runs)\/(\d+)\/(?:jobs|annotations)/.exec(args[1]);
      if (kind === 'check-runs') return JSON.stringify(annotations[id] ?? []);
      const listed = Array.isArray(jobs) || jobs === null ? jobs : jobs[id] ?? null;
      const newest = Math.max(...(listed ?? []).map((job) => job.run_attempt ?? 1));
      return JSON.stringify(/filter=all/.test(args[1]) ? listed : listed?.filter((job) => (job.run_attempt ?? 1) === newest) ?? null);
    }),
  });
  const holds = (...input) => read(...input).red.map(({ databaseId, failedJobs }) => [databaseId, ...failedJobs]);

  it('is a finished run of main, with the lanes that failed and not the aggregate over them', () => {
    const { red, unread, green } = read([row(7, ''), row(5, 'failure'), row(4, 'success')], [failed('MCP'), AGGREGATE]);
    assert.deepEqual(red.map(({ name, url, failedJobs }) => [name, url, failedJobs]), [['post-merge Checks run', 'https://x/5', ['MCP']]]);
    assert.deepEqual([unread, green], [[], null]);
    assert.equal(read([row(4, 'success')], []).green, row(4).headSha);
    assert.equal(read([row(7, 'success')], []).green, null, 'the Rust run passed on an older commit');
  });

  it('is lifted by a later green run whose commit contains its commit, also one created before it ended', () => {
    const red = row(3, 'failure', 10, 20);
    assert.deepEqual(holds([row(4, 'success', 21), red], [failed('MCP')]), []);
    assert.deepEqual(holds([row(4, 'success', 12, 15), red], [failed('MCP')]), [], 'it planned from the last green commit, so it covered the red one');
    assert.deepEqual(holds([{ ...row(4, 'success', 21), headSha: red.headSha }, red], [failed('MCP')]), [], 'main started again on the same commit');
    assert.deepEqual(holds([row(4, 'success', 21), red], [failed('MCP')], { contained: false }), [[3, 'MCP']], 'its commit does not contain the red one, or GitHub cannot tell');
    assert.deepEqual(holds([red, row(2, 'success', 5, 40, 2)], [failed('MCP')]), [[3, 'MCP']], 'an older run was rerun');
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
  });

  it('is a run cut off by a time limit, or cancelled after a job failed, but not one a person cancelled', () => {
    const rows = [row(3, 'cancelled'), row(2, 'success')];
    const cut = { ...job(8, 'Lint Rust on Windows', 'cancelled', 9), stopped_steps: ['Lint'] };
    assert.deepEqual(holds(rows, [cut]), [[3, 'Lint Rust on Windows']]);
    const byPerson = { annotations: { 8: ['The run was canceled by @someone.', 'The operation was canceled.'] } };
    assert.deepEqual(holds(rows, [cut], byPerson), []);
    assert.deepEqual(holds(rows, [cut, { ...failed('MCP'), id: 7 }], byPerson), [[3, 'MCP']]);
    assert.deepEqual(read([rows[0]], [cut], byPerson), { red: [], unread: ['post-merge Checks run'], green: null });
  });

  it('is not a run red only for want of a runner, though what reads its jobs failed for it', () => {
    const untaken = (name) => job(8, name, 'cancelled', 0);
    const noPlan = { ...failed('MCP'), stopped_steps: ['Require impact plan'] };
    for (const jobs of [[untaken('MCP'), AGGREGATE], [untaken('Check impact plan'), noPlan, AGGREGATE]]) {
      assert.deepEqual(read([row(5, 'failure')], jobs), { red: [], unread: [], green: null });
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

test('a browser suite that is red run after run is red since the first of them', () => {
  const row = (databaseId, conclusion, hour, displayTitle = 'Browser suite: whole run') => ({ databaseId, conclusion, displayTitle, event: 'schedule', headBranch: 'main', headSha: String(databaseId).repeat(40), createdAt: `2026-12-18T${hour}:00:00Z`, updatedAt: `2026-12-18T${hour}:12:00Z`, url: `https://x/${databaseId}` });
  const github = (rows) => createGithub('owner/repo', (args) => (args[0] === 'run' ? JSON.stringify(rows) : ''));
  const read = (rows) => github(rows).readMainRun('e2e.yml', ['schedule'], { fullBrowser: true });
  const verdict = read([row(4, 'failure', '09'), row(3, 'failure', '07'), row(9, 'failure', '06', 'a change'), row(2, 'success', '05'), row(1, 'failure', '01')]);
  assert.deepEqual([verdict.redSince, verdict.headSha], ['2026-12-18T07:12:00Z', '4'.repeat(40)]);
  const [browser] = MAIN_RUN_CHECKS;
  assert.match(describeMainRun(browser, verdict, Date.parse('2026-12-18T10:00:00Z')), /; red for 2 hours, and 2 are the limit: revert/);
  assert.equal(read([row(2, 'success', '05'), row(1, 'failure', '01')]).redSince, undefined);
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

describe("main's whole Rust run", () => {
  const now = Date.parse('2026-12-24T12:00:00Z');
  const whole = MAIN_RUN_CHECKS.find((check) => check.wholeRustRun);
  const [green, red, main] = ['a', 'b', 'c'].map((letter) => letter.repeat(40));
  const everyJob = [PORTABLE_JOB, ...WHOLE_RUN_JOBS].map((name) => ({ name, conclusion: 'success' }));
  const run = (databaseId, event, conclusion, headSha, createdAt = '2026-12-24T11:23:00Z') => ({ databaseId, event, conclusion, headSha, createdAt, url: `https://x/${databaseId}` });
  /** What a landing says of main's Rust runs, newest first; `merged` is what `compare` answers. */
  const said = (rows, { jobs = [job(1, 'Test Rust on Windows', 'failure', 14)], greenJobs = () => everyJob, merged, asked = [] } = {}) => {
    const github = createGithub('owner/repo', (args) => {
      asked.push(args);
      const greenRun = /\/runs\/(\d+)\/jobs\?per_page=100$/.exec(args[1]);
      if (greenRun) return JSON.stringify({ jobs: greenJobs(Number(greenRun[1])) });
      if (args[0] === 'run') return JSON.stringify(rows);
      return args.some((arg) => arg.includes('/compare/')) ? merged : JSON.stringify(jobs);
    });
    return describeMainRun(whole, github.readMainRun(whole.workflow, whole.events, { wholeRustRun: true }), now);
  };

  it('holds no merge, red or not', () => {
    const rows = [run(9, 'schedule', 'failure', red)];
    const deps = { gh: createGithub('owner/repo', (args) => (args[0] === 'run' ? JSON.stringify(args.includes('repository_dispatch') ? [run(1, 'repository_dispatch', 'success', main)] : rows) : JSON.stringify([]))) };
    assert.deepEqual(redOnMain(deps), { red: [], unread: [], green: main });
  });

  it('is read past the hourly runs between two of them, and a red one is told with its jobs and what merged since the last green one', () => {
    const asked = [];
    const rows = [...Array.from({ length: 30 }, (_, index) => run(100 + index, 'repository_dispatch', 'success', main)), run(9, 'schedule', 'failure', red), run(8, 'workflow_dispatch', 'success', green)];
    const line = said(rows, { asked, merged: 'feat: one (#1)\nfix: a commit of its own\nfeat: two (#2)\n' });
    assert.match(line, /^the whole Rust run on main failed on 2026-12-24 \(https:\/\/x\/9\) in Test Rust on Windows; merging continues, but a release is refused/);
    assert.match(line, /; merged since aaaaaaaaa, the last green one: feat: two \(#2\); feat: one \(#1\)$/);
    assert.ok(asked.some((args) => args.includes(`repos/owner/repo/compare/${green}...${red}?per_page=100`)));
    assert.equal(asked[0][asked[0].indexOf('--limit') + 1], '100');
  });

  it('counts the merges past the eight newest, and says when there is no green one, no merge or no answer', () => {
    const rows = [run(9, 'schedule', 'failure', red), run(8, 'schedule', 'success', green)];
    assert.match(said(rows, { merged: Array.from({ length: 10 }, (_, index) => `feat: x (#${index})`).join('\n') }), /one: feat: x \(#9\); .*feat: x \(#2\) and 2 more$/);
    assert.match(said(rows, { merged: '' }), /; nothing merged since aaaaaaaaa, the last green one, so look at the runner before the code$/);
    assert.match(said(rows, {}), /; what merged since aaaaaaaaa, the last green one, could not be read$/);
    assert.match(said(rows.slice(0, 1)), /; no green one is among main's latest runs$/);
  });

  it('says until when a red one may be repaired, then that what broke it is reverted, counted from the first red after the last green', () => {
    const ended = (row, updatedAt) => ({ ...row, updatedAt });
    const lastGreen = run(7, 'schedule', 'success', green, '2026-12-24T03:00:00Z');
    const once = [ended(run(9, 'schedule', 'failure', red), '2026-12-24T11:50:00Z'), lastGreen];
    assert.match(said(once, { merged: '' }), /; not repaired by 13:50 UTC, the merge that broke it is reverted; nothing merged since/);
    const again = [once[0], ended(run(8, 'schedule', 'failure', red, '2026-12-24T07:23:00Z'), '2026-12-24T08:10:00Z'), lastGreen, ended(run(6, 'schedule', 'failure', red, '2026-12-23T07:23:00Z'), '2026-12-23T08:10:00Z')];
    assert.match(said(again, { merged: '' }), /; red for 3 hours, and 2 are the limit: revert the merge that broke it \(`git revert -m 1 <merge>`/);
  });

  it('is called unknown after six hours without a run, not after five', () => {
    const at = (createdAt) => describeMainRun(whole, { conclusion: 'success', createdAt, url: 'u' }, now);
    assert.equal(at('2026-12-24T07:00:00Z'), null);
    assert.match(at('2026-12-24T05:00:00Z'), /a defect of Windows or the app on Linux merged since then is unknown/);
  });

  it('names a run whose job hit its time limit as red, and passes over one that only gave way', () => {
    const rows = [run(9, 'schedule', 'cancelled', red), run(8, 'schedule', 'success', green)];
    assert.match(said(rows, { jobs: [job(1, 'Test Rust on macOS', 'cancelled', 14)], merged: '' }), /failed on 2026-12-24 \(https:\/\/x\/9\) in Test Rust on macOS/);
    assert.equal(said(rows, { jobs: [job(1, 'Test Rust on macOS', 'cancelled', 0)] }), null);
    assert.equal(said(rows, { jobs: [] }), null);
  });

  it('says a job no runner took never ran and how to rerun it', () => {
    const jobs = [job(1, 'Test Rust on Windows', 'success', 14), job(2, 'Lint Rust on macOS', 'cancelled', 0)];
    assert.equal(said([run(9, 'schedule', 'failure', red)], { jobs }), 'the whole Rust run on main did not run Lint Rust on macOS on 2026-12-24 (https://x/9): no runner took it, so nothing there passed or failed; rerun it with `gh run rerun 9 --failed`');
  });

  it('is said to be missing when no such run is listed, and nothing is said when the list is unreadable', () => {
    assert.match(said([]), /^no whole Rust run is among main's latest runs, so what Windows and Linux make of main is unknown/);
    assert.equal(createGithub('owner/repo', () => undefined).readMainRun(whole.workflow, whole.events, { wholeRustRun: true }), null);
  });

  it('is not a green run that left jobs out, such as the hourly macOS run before it', () => {
    const hourly = everyJob.map((entry) => (entry.name.endsWith('on macOS') ? entry : { ...entry, conclusion: 'skipped' }));
    const rows = [run(9, 'schedule', 'success', main), run(8, 'schedule', 'failure', red), run(7, 'schedule', 'success', green)];
    assert.match(said(rows, { greenJobs: (id) => (id === 9 ? hourly : everyJob), merged: '' }), /failed on 2026-12-24 \(https:\/\/x\/8\)/);
    assert.equal(said(rows), null, 'a whole green one after it lifts the red');
    assert.match(said([rows[0]], { greenJobs: () => hourly }), /^no whole Rust run is among/);
    const start = (greenJobs) => createGithub('owner/repo', (args) => (args[0] === 'api' ? JSON.stringify({ jobs: greenJobs }) : JSON.stringify(args.includes('schedule') ? [rows[0]] : []))).newestWholeRustRunStart();
    assert.equal(start(hourly), 0);
    assert.equal(start(everyJob), Date.parse(rows[0].createdAt));
  });

  it('is asked for by a landing when none started for six hours, however the last one ended', () => {
    const started = (startedAt) => {
      let count = 0;
      startWholeRustRunIfDue({ now: () => now, log: () => {}, gh: { newestWholeRustRunStart: () => startedAt, startOnMain: () => { count += 1; return true; } } });
      return count;
    };
    assert.equal(started(Date.parse('2026-12-24T05:59:00Z')), 1);
    assert.equal(started(0), 1, 'none is listed');
    assert.equal(started(Date.parse('2026-12-24T07:00:00Z')), 0);
    assert.equal(started(null), 0, 'an unreadable list starts nothing');
  });

  it('reads the newest start of either event, whatever it concluded', () => {
    const start = (rows) => createGithub('owner/repo', (args) => rows[args[args.indexOf('--event') + 1]]).newestWholeRustRunStart();
    const row = (createdAt) => JSON.stringify([{ createdAt, event: 'schedule', conclusion: 'failure' }]);
    assert.equal(start({ schedule: row('2026-12-24T03:00:00Z'), workflow_dispatch: row('2026-12-24T09:00:00Z') }), Date.parse('2026-12-24T09:00:00Z'));
    assert.equal(start({ schedule: '[]', workflow_dispatch: '[]' }), 0);
    assert.equal(start({ schedule: '[]', workflow_dispatch: undefined }), null);
  });
});

describe("a head of main that no run has checked", () => {
  const now = Date.parse('2026-12-25T12:00:00Z');
  const [head, older] = ['a', 'b'].map((letter) => letter.repeat(40));
  const run = (headSha, minutesAgo, conclusion = 'success') => ({ headSha, conclusion, createdAt: new Date(now - minutesAgo * 60_000).toISOString() });
  /** What is said of a head merged `merged` minutes ago over these newest runs of Checks, and of Rust when it differs. */
  const said = (checks, { merged = 20, rust = checks } = {}) => mainHealthWarnings({
    now: () => now,
    gh: createGithub('owner/repo', (args) => {
      if (args[1].endsWith('/commits/main')) return JSON.stringify({ sha: head, at: new Date(now - merged * 60_000).toISOString() });
      if (!args.includes('conclusion,createdAt,headSha')) return undefined;
      const rows = args.includes('checks.yml') ? checks : rust;
      return rows && JSON.stringify(rows);
    }),
  }).filter((line) => line.startsWith("main's head"));

  it('is named with the command once the newest start is two hours old, however new the head is', () => {
    assert.deepEqual(said([run(older, 130)]), ["main's head aaaaaaaaa has no post-merge Checks run and no post-merge Rust run, and the newest started 2 hours ago; start them: `gh workflow run main-checks.yml --ref main -f now=true`"]);
    assert.match(said([])[0], /and none is listed for any commit; start them/);
    assert.equal(said([run(head, 10, 'cancelled'), run(older, 130)]).length, 1, 'a cancelled run gave no verdict');
    assert.deepEqual(said([run(older, 110)]), [], 'a start is not long due');
    assert.deepEqual(said([run(older, 600)], { merged: 5 }), [], 'its landing is starting them');
  });

  it('is named when only its Rust run is missing', () => {
    assert.match(said([run(head, 15)], { rust: [run(older, 180)] })[0], /^main's head aaaaaaaaa has no post-merge Rust run, and the newest started 3 hours ago/);
  });

  it('is not one with a run, whatever it ended in, nor one GitHub cannot tell of', () => {
    for (const conclusion of ['success', 'failure', '']) assert.deepEqual(said([run(head, 300, conclusion), run(older, 400)]), []);
    assert.deepEqual(said(undefined), []);
  });
});
