import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import '../lib/test-git/own-git-config.mjs';
import { REQUIRED_CONTEXTS, DRAFT_ROLLUP, green, red } from '../lib/landing/pr-land/recorded-rollup.mjs';
import { component, fakeWorld, MAIN, ready, called } from '../lib/landing/pr-land/fake-github.mjs';
import { fastGates, runFastChecks } from '../lib/landing/pr-land/fast-checks.mjs';
import { createGithub } from '../lib/landing/pr-land/github-cli.mjs';
import { createGit } from '../lib/landing/pr-land/landing-deps.mjs';
import { runSharedTests, sharedTestCommands, sharedTestPlan } from '../lib/landing/pr-land/shared-tests.mjs';
import { runPrLand } from './pr-land.mjs';

const land = (world, argv) => runPrLand(argv, world.io, () => world.deps);
const merged = (world) => called(world, 'mergePr').map(([, number]) => number);
const said = (world) => world.out.join('\n');

/** A red run's jobs, every check's job stopped at `step`: `red()` names job 1 for each context. */
const stoppedAt = (step) => () => [{ id: 1, name: 'MCP', status: 'completed', conclusion: 'failure', runner_name: 'r', steps: 9, stopped_steps: [step] }];
/** The runner, not the code: the dependency install failed. */
const setupFailed = stoppedAt('Install dependencies');
/** The code: a test step failed. */
const testFailed = stoppedAt('Run affected MCP boundary evidence');


describe('pnpm pr:land <n>', () => {
  const RED_TEST = () => ({ state: 'failed', command: 'node --test scripts/both.test.mjs', detail: 'node --test: exit 1' });

  it('marks a draft ready, waits for its own CI and merges the head that run measured', () => {
    const world = fakeWorld({ prs: [component(26)] });
    assert.equal(land(world, ['26']), 0);
    assert.equal(called(world, 'markReady').length, 1);
    assert.deepEqual(called(world, 'mergePr'), [['mergePr', 26, { sha: component(26).headRefOid, title: 'feat: change 26 (#26)' }]]);
    assert.equal(called(world, 'sharedTests').length, 0, 'its head contains main, so its own run tested the tree that lands');
    assert.deepEqual(called(world, 'deleteBranch'), [['deleteBranch', 'feat/change-26', component(26).headRefOid]]);
    assert.deepEqual(called(world, 'clearLanded'), [['clearLanded', 'feat/change-26']]);
  });

  it('merges a green pull request at once, and clears one already merged', () => {
    const world = fakeWorld({ prs: [ready(22), ready(23, { state: 'MERGED' })] });
    assert.equal(land(world, ['22']), 0);
    assert.equal(world.events.length, 0, 'it waited for nothing');
    assert.equal(land(world, ['23']), 0);
    assert.deepEqual(merged(world), [22]);
    assert.deepEqual(called(world, 'clearLanded').map(([, branch]) => branch), ['feat/change-22', 'feat/change-23']);
  });

  it('merges a green one behind main once the tests both sides reach pass here, whatever either changed', () => {
    for (const [title, files, moves] of [
      ['disjoint', ['src/a.ts'], ['src/elsewhere.ts']],
      ['other lines of the same file', ['src/a.ts'], ['src/a.ts']],
      ['Rust on both sides', ['src-tauri/src/a.rs'], ['src-tauri/src/b.rs']],
      ['a file every lane reads', ['package.json'], ['pnpm-lock.yaml']],
    ]) {
      const world = fakeWorld({ prs: [ready(37, { files })], mainMoves: () => moves });
      assert.equal(land(world, ['37']), 0, title);
      const [[, input], ...more] = called(world, 'sharedTests');
      assert.deepEqual([input.head, input.prFiles, input.mainFiles, more], [ready(37).headRefOid, files, moves, []], title);
      assert.deepEqual(merged(world), [37], title);
    }
  });

  it('runs those tests only once its own CI is green', () => {
    const world = fakeWorld({ prs: [component(42)], mainMoves: () => ['src/elsewhere.ts'] });
    assert.equal(land(world, ['42']), 0);
    const order = world.calls.map(([name]) => name).filter((name) => ['fastChecks', 'markReady', 'sharedTests', 'mergePr'].includes(name));
    assert.deepEqual(order, ['fastChecks', 'markReady', 'sharedTests', 'mergePr']);
  });

  it('refuses one that conflicts with main, naming the commands, before it runs a test', () => {
    const world = fakeWorld({ prs: [ready(38)], mainMoves: () => ['src/change-38.ts'], mainConflicts: new Set([38]) });
    assert.equal(land(world, ['38']), 1);
    assert.match(said(world), /ERROR PR #38 conflicts with main[^]*git fetch origin && git merge origin\/main/);
    assert.deepEqual([merged(world), called(world, 'sharedTests')], [[], []]);
  });

  it('refuses one a shared test fails, naming the test and the next step', () => {
    const world = fakeWorld({ prs: [ready(39)], mainMoves: () => ['src/elsewhere.ts'], sharedTests: RED_TEST });
    assert.equal(land(world, ['39']), 1);
    assert.match(said(world), /ERROR PR #39 fails on the trial merge with main, though each is green alone: node --test: exit 1\n {4}node --test scripts\/both\.test\.mjs[^]*git merge origin\/main/);
    assert.deepEqual([merged(world), called(world, 'clearLanded')], [[], []]);
  });

  it('refuses one it could not judge or compare, and says so', () => {
    const world = fakeWorld({ prs: [ready(40)], mainMoves: () => ['src/elsewhere.ts'], sharedTests: () => ({ state: 'error', detail: 'its packages could not be installed' }) });
    assert.equal(land(world, ['40']), 1);
    assert.match(said(world), /was not judged on the trial merge with main: its packages could not be installed/);
    const offline = fakeWorld({ prs: [ready(41)] });
    offline.deps.git.fetch = () => false;
    assert.equal(land(offline, ['41']), 1);
    assert.match(said(offline), /ERROR PR #41 could not be fetched with main/);
    assert.deepEqual([merged(world), merged(offline)], [[], []]);
  });

  describe('main moving while the shared tests run', () => {
    const moving = (extra) => {
      let head = '1'.repeat(40);
      const conflicts = new Set();
      const world = fakeWorld({
        prs: [ready(44)], mainHead: () => head, mainMoves: () => ['src/elsewhere.ts'], mainConflicts: conflicts,
        sharedTests: () => {
          head = '2'.repeat(40);
          extra?.(conflicts);
          return { state: 'passed', detail: 'ok' };
        },
      });
      return world;
    };

    it('is not chased: it merges when the new trial merge is clean, and says so in one line', () => {
      const world = moving();
      assert.equal(land(world, ['44']), 0);
      assert.equal(called(world, 'sharedTests').length, 1);
      assert.equal(world.out.filter((line) => /main moved to 222222222 during those tests; PR #44 still merges cleanly/.test(line)).length, 1);
      assert.deepEqual(merged(world), [44]);
    });

    it('refuses when it moved into a conflict', () => {
      const world = moving((conflicts) => conflicts.add(44));
      assert.equal(land(world, ['44']), 1);
      assert.match(said(world), /ERROR PR #44 conflicts with main/);
      assert.deepEqual(merged(world), []);
    });
  });

  describe('two landers at once', () => {
    it('both merge, neither waiting for the other', () => {
      let head = '1'.repeat(40);
      let world;
      world = fakeWorld({
        prs: [ready(51), ready(52)], mainHead: () => head, mainMoves: () => ['src/elsewhere.ts'],
        sharedTests: ({ head: sha }) => {
          if (sha === ready(51).headRefOid) {
            assert.equal(land(world, ['52']), 0);
            head = '2'.repeat(40);
          }
          return { state: 'passed', detail: 'ok' };
        },
      });
      assert.equal(land(world, ['51']), 0);
      assert.deepEqual(merged(world), [52, 51]);
      assert.equal(world.events.length, 0);
    });

    it('asks again while GitHub is busy with the other merge, and hands back what that merge made conflict', () => {
      for (const [then, code] of [[{}, 0], [{ mergeable: 'CONFLICTING' }, 1]]) {
        const world = fakeWorld({ prs: [ready(53)] });
        const { mergePr } = world.deps.gh;
        let asked = 0;
        world.deps.gh.mergePr = (...args) => {
          asked += 1;
          if (asked > 1) return mergePr(...args);
          Object.assign(world.pulls.get(53), then);
          return { ok: false, detail: 'Base branch was modified. Review and try the merge again.' };
        };
        assert.equal(land(world, ['53']), code);
        assert.equal(asked, code === 0 ? 2 : 1);
      }
    });

    it('stops asking a GitHub that keeps refusing, and says what it answered', () => {
      const world = fakeWorld({ prs: [ready(54)] });
      world.deps.gh.mergePr = () => ({ ok: false, detail: 'HTTP 405: Merge commits are not allowed' });
      assert.equal(land(world, ['54']), 1);
      assert.match(said(world), /ERROR PR #54 was refused by GitHub 6 times: HTTP 405: Merge commits are not allowed/);
    });
  });

  it('reads the pull request again after the shared tests: a push starts over, a draft or a retarget stops', () => {
    const during = (change) => {
      let world;
      world = fakeWorld({ prs: [ready(45)], mainMoves: () => ['src/elsewhere.ts'], sharedTests: () => { Object.assign(world.pulls.get(45), change); change = {}; return { state: 'passed', detail: 'ok' }; } });
      return { world, code: land(world, ['45', '--timeout-minutes=30']) };
    };
    const pushed = during({ headRefOid: 'f'.repeat(40) });
    assert.equal(pushed.code, 0);
    assert.equal(called(pushed.world, 'mergePr')[0][2].sha, 'f'.repeat(40));
    assert.equal(called(pushed.world, 'sharedTests').length, 2, 'the new head was tested too');
    for (const change of [{ isDraft: true }, { baseRefName: 'release' }]) {
      const { world, code } = during(change);
      assert.equal(code, 1);
      assert.deepEqual(merged(world), []);
    }
  });

  describe('while main is red', () => {
    const OLDER = 'a'.repeat(40);
    const RED = { conclusion: 'failure', createdAt: '2026-09-26T09:00:00Z', url: 'https://x/runs/9', databaseId: 9, event: 'repository_dispatch' };
    const redMain = (workflow, run) => fakeWorld({ prs: [ready(55)], mainRun: (asked, events) => (asked === workflow && events.join() === 'repository_dispatch' ? run : { conclusion: 'success', createdAt: '2026-09-26T09:30:00Z', url: 'u' }) });

    for (const workflow of ['checks.yml', 'windows-beta-check.yml']) {
      it(`refuses to merge, naming the run and the failed job, but for its repair: ${workflow}`, () => {
        const world = redMain(workflow, { ...RED, failedJobs: ['Unit · Contract'] });
        assert.equal(land(world, ['55']), 1);
        assert.match(said(world), /ERROR PR #55 is green, but main is red[^]*Unit · Contract https:\/\/x\/runs\/9/);
        assert.deepEqual(merged(world), []);
        assert.deepEqual(called(world, 'startOnMain'), [], 'nothing merged, so nothing starts');
        assert.equal(land(world, ['55', '--repairs-main']), 0);
        assert.deepEqual(merged(world), [55]);
        // The last checks started this minute; a repair does not wait out the hour, nor does the workflow it starts.
        assert.deepEqual(called(world, 'startOnMain'), [['startOnMain', 'main-checks.yml', ['now=true']]]);
      });
    }

    it('refuses when main turned red while the shared tests ran', () => {
      let red = false;
      const world = fakeWorld({
        prs: [ready(55)], mainMoves: () => ['src/elsewhere.ts'],
        mainRun: () => (red ? { ...RED, failedJobs: ['MCP'] } : { conclusion: 'success', createdAt: '2026-09-26T09:30:00Z', url: 'u' }),
        sharedTests: () => ((red = true), { state: 'passed', detail: 'ok' }),
      });
      assert.equal(land(world, ['55']), 1);
      assert.match(said(world), /ERROR PR #55 is green, but main is red/);
      assert.deepEqual(merged(world), []);
    });

    it('merges what main alone fails the same way here only when its runs on GitHub passed that very commit', () => {
      const green = (headSha) => ({ conclusion: 'success', createdAt: '2026-09-26T09:30:00Z', url: 'u', headSha });
      for (const [runs, code, why, starts] of [
        [[green(MAIN), green(MAIN)], 0, /main alone fails pnpm exec vitest the same way on this computer while its own runs on GitHub passed that commit, so that does not hold PR #55/, 0],
        [[{ ...RED, unrunJobs: ['MCP'] }, green(MAIN)], 1, /ERROR PR #55 was not judged: main@main00000 alone already fails pnpm exec vitest on this computer/, 1],
        // Green at 10:00, broken by two merges since: the old verdict does not excuse the test.
        [[green(OLDER), green(OLDER)], 1, /ERROR PR #55 was not judged[^]*its checks were asked for now/, 1],
        [[green(MAIN), green(OLDER)], 1, /ERROR PR #55 was not judged/, 1],
      ]) {
        const world = fakeWorld({ prs: [ready(55)], mainChecks: () => ({ startedAt: 0, headSha: code === 0 ? MAIN : OLDER }), mainRun: (workflow, events) => runs[Number(workflow !== 'checks.yml' || events.join() !== 'repository_dispatch')] });
        world.deps.git.isAncestor = () => false;
        world.deps.sharedTests = () => ({ state: 'passed', detail: 'ok', failsOnMain: ['pnpm exec vitest'] });
        assert.equal(land(world, ['55']), code);
        assert.match(said(world), why);
        assert.deepEqual(merged(world), code === 0 ? [55] : []);
        assert.equal(called(world, 'startOnMain').filter(([, , inputs]) => inputs?.join() === 'now=true').length, starts);
      }
    });

    it('starts the checks of a head no run has checked, since no refused landing would, and says so', () => {
      // The repair landed within the hour of the last start, or its start came to nothing, or it came another way.
      const held = (mainChecks, start = () => true) => {
        const world = redMain('checks.yml', { ...RED, headSha: OLDER, failedJobs: ['MCP'] });
        world.deps.gh.newestMainChecks = mainChecks;
        const asked = [];
        world.deps.gh.startOnMain = (...args) => (asked.push(args), start());
        assert.equal(land(world, ['55']), 1);
        return { asked, said: said(world) };
      };
      const on = (headSha) => ({ startedAt: Date.parse('2026-09-26T09:50:00Z'), headSha });
      const unchecked = held(() => on(OLDER));
      assert.deepEqual(unchecked.asked, [['main-checks.yml', ['now=true']]]);
      assert.match(unchecked.said, /ERROR {3}No run had checked main@main00000, so its checks were asked for now\./);
      assert.match(held(() => on(OLDER), () => false).said, /could not be started; start them: `gh workflow run main-checks\.yml --ref main -f now=true`/);
      const checked = held(() => on(MAIN));
      assert.deepEqual(checked.asked, [], 'the next waiting landing finds the run of the first');
      assert.doesNotMatch(checked.said, /main@/);
      const half = held((workflow) => on(workflow === 'checks.yml' ? MAIN : OLDER));
      assert.deepEqual(half.asked, [], 'each landing would start the other checks again');
      assert.match(half.said, /main@main00000 has no post-merge Rust run, though its other checks started; once those end: `gh workflow run/);
      const unread = held(() => null);
      assert.deepEqual(unread.asked, []);
      assert.match(unread.said, /could not be read; if it is not: `gh workflow run/);
    });

    it('merges when only jobs no runner took made it red, or when it cannot be read, which it says', () => {
      const unrun = redMain('checks.yml', { ...RED, unrunJobs: ['MCP'] });
      assert.equal(land(unrun, ['55']), 0);
      for (const run of [null, RED]) {
        const world = redMain('checks.yml', run);
        assert.equal(land(world, ['55']), 0);
        assert.match(said(world), /ERROR warning: the post-merge Checks run on main could not be read; merging without its verdict/);
      }
    });

    it('merges when the red is of a check that holds nothing, which stays a warning', () => {
      const world = fakeWorld({ prs: [ready(56)], mainRun: (workflow, events) => (events.join() === 'repository_dispatch' && ['checks.yml', 'windows-beta-check.yml'].includes(workflow) ? { conclusion: 'success', createdAt: '2026-09-26T09:30:00Z', url: 'u' } : { ...RED, url: `https://x/${workflow}`, failedJobs: ['Test'] }) });
      assert.equal(land(world, ['56']), 0);
      assert.equal(world.out.filter((line) => line.startsWith('ERROR warning:')).length, 5);
    });
  });

  describe("main's own checks after a merge", () => {
    const started = (mainChecks, change = {}) => {
      const world = fakeWorld({ prs: [ready(58, change)], ...(mainChecks ? { mainChecks } : {}) });
      assert.equal(land(world, ['58']), 0);
      return { world, starts: called(world, 'startOnMain').map(([, ...asked]) => asked) };
    };
    const NOW = Date.parse('2026-09-26T10:00:00Z');
    const ago = (minutes) => () => ({ startedAt: NOW - minutes * 60_000, headSha: 'a'.repeat(40) });

    it('start when none started for an hour, and wait when one did', () => {
      assert.deepEqual(started(ago(61)).starts, [['main-checks.yml']]);
      assert.deepEqual(started(ago(0)).starts, []);
      assert.deepEqual(started(ago(50)).starts, []);
      assert.deepEqual(started(() => ({ startedAt: 0, headSha: null })).starts, [['main-checks.yml']], 'none is listed');
      assert.deepEqual(started(() => null).starts, [], 'an unreadable list starts nothing');
    });

    it('start both whole runs right after an integration branch, whose required checks alone it waited for, and after no other', () => {
      const landed = (headRefName, start = () => true) => {
        const world = fakeWorld({ prs: [ready(58, { headRefName })] });
        const asked = [];
        world.deps.gh.startOnMain = (workflow) => (asked.push(workflow), start());
        world.deps.gh.startWholeBrowserRun = () => (asked.push('e2e.yml'), start());
        assert.equal(land(world, ['58']), 0);
        return { asked, said: said(world) };
      };
      const integration = landed('integration/work-tabs-2026-12-31');
      assert.deepEqual(integration.asked, ['windows-beta-check.yml', 'e2e.yml']);
      assert.match(integration.said, /started a whole Rust run on main: an integration branch merged/);
      assert.deepEqual(landed('feat/integration-of-tabs').asked, []);
      const refused = landed('integration/work-tabs-2026-12-31', () => false).said;
      for (const workflow of ['windows-beta-check.yml', 'e2e.yml']) assert.match(refused, new RegExp(`ERROR warning: .*start it: \`gh workflow run ${workflow.replace('.', '\\.')} --ref main\``));
    });

    it('start the website at once for the facts of a release', () => {
      assert.deepEqual(started(null, { headRefName: 'chore/download-facts-v2.18.0' }).starts, [['deploy-pages.yml']]);
      const world = fakeWorld({ prs: [ready(58, { headRefName: 'chore/download-facts-v2.18.0' })] });
      world.deps.gh.startOnMain = () => false;
      assert.equal(land(world, ['58']), 0);
      assert.match(said(world), /ERROR warning: the website could not be started.*`gh workflow run deploy-pages\.yml --ref main`/);
    });

    it('name the command when a repair could not start them', () => {
      const world = fakeWorld({ prs: [ready(59)] });
      world.deps.gh.startOnMain = () => false;
      assert.equal(land(world, ['59', '--repairs-main']), 0);
      assert.match(said(world), /ERROR warning: main's checks could not be started.*`gh workflow run main-checks\.yml --ref main -f now=true`/);
    });
  });

  it('leaves a fork, another base and a conflict to a person before anything is written', () => {
    for (const [change, why] of [[{ isCrossRepository: true }, /comes from a fork/], [{ baseRefName: 'release' }, /targets release/], [{ mergeable: 'CONFLICTING' }, /conflicts with main/]]) {
      const world = fakeWorld({ prs: [component(57, change)] });
      assert.equal(land(world, ['57']), 1);
      assert.match(said(world), why);
      assert.deepEqual(['markReady', 'fastChecks', 'mergePr'].flatMap((name) => called(world, name)), []);
    }
  });

  it('`pnpm pr:ci` marks a draft ready and leaves, and asks nothing of a ready one', () => {
    const world = fakeWorld({ prs: [component(58), ready(59)] });
    assert.equal(land(world, ['--ci', '58']), 0);
    assert.equal(land(world, ['--ci', '59']), 0);
    assert.deepEqual(called(world, 'markReady'), [['markReady', 58]]);
    assert.deepEqual([merged(world), world.events], [[], []]);
  });

  it('waits for the run already going on a ready pull request without asking for another', () => {
    const running = REQUIRED_CONTEXTS.map((name) => ({ name, status: 'IN_PROGRESS', conclusion: '', startedAt: '2026-09-26T10:01:00Z' }));
    const world = fakeWorld({ prs: [component(27, { isDraft: false, statusCheckRollup: running, ownCiPolls: 0 })] });
    assert.equal(land(world, ['27']), 0);
    assert.equal(called(world, 'markReady').length, 0);
    assert.equal(called(world, 'mergePr')[0][1], 27);
  });

  describe('a rerun just asked for, whose requeued jobs the rollup does not list yet', () => {
    const queuedFor = (reads) => {
      let left = reads;
      return () => [{ id: 7, name: 'Rust Checks', path: '.github/workflows/windows-beta-check.yml', status: left-- > 0 ? 'queued' : 'completed', conclusion: null }];
    };

    it('holds a merge that reads green', () => {
      const world = fakeWorld({ prs: [component(42)], ownRuns: queuedFor(4) });
      assert.equal(land(world, ['42']), 0);
      const before = world.calls.slice(0, world.calls.findIndex(([name]) => name === 'mergePr')).filter(([name]) => name === 'listWorkflowRuns').length;
      assert.ok(before > 4, 'it merged while the run was queued');
    });

    it('is not waited for once --allow-failing names the lane', () => {
      const going = (name) => ({ name, status: 'queued', conclusion: null, runner_name: '', steps: 0 });
      const landWith = (runJobs) => {
        const world = fakeWorld({ prs: [component(43)], ownRuns: queuedFor(Number.POSITIVE_INFINITY), runJobs });
        world.deps.gh.listRunJobs = () => runJobs();
        return [land(world, ['43', '--allow-failing=Test Rust on Windows', '--timeout-minutes=5']), merged(world)];
      };
      assert.deepEqual(landWith(() => [going('Test Rust on Windows')]), [0, [43]]);
      // Another job of that run, or jobs that cannot be read, may still fail.
      for (const jobs of [[going('Test Rust on Windows'), going('Lint Rust on Windows')], [], null]) assert.deepEqual(landWith(() => jobs), [1, []]);
    });
  });

  it('hands back a head whose workflow file GitHub could not start, which its checks never show', () => {
    const broken = () => [{ id: 7, name: 'w', path: '.github/workflows/w.yml', status: 'completed', conclusion: 'failure', url: 'https://x/runs/7' }];
    // Another workflow's file, beside green checks; and the required one's own, which then never reports.
    for (const ownCi of [() => green(), () => []]) {
      const world = fakeWorld({ prs: [component(46)], ownRuns: broken, ownCi });
      assert.equal(land(world, ['46']), 1);
      assert.match(said(world), /\.github\/workflows\/w\.yml failed before any job ran \(workflow file error\)/);
      assert.deepEqual([merged(world), called(world, 'markDraft'), called(world, 'rerunFailed')], [[], [], []]);
    }
    const fixed = fakeWorld({ prs: [ready(47)], ownRuns: () => [...broken(), { ...broken()[0], id: 8, conclusion: 'success' }] });
    assert.equal(land(fixed, ['47']), 0, 'only the newest run of a workflow counts');
  });

  it('hands back an own run red at a test step without rerunning it', () => {
    const world = fakeWorld({ prs: [component(31)], ownCi: () => red(['MCP'], 4343), runJobs: testFailed });
    assert.equal(land(world, ['31']), 1);
    assert.equal(called(world, 'rerunFailed').length, 0);
    assert.match(world.out.join('\n'), /was not rerun \(it failed at Run affected MCP boundary evidence, which judges the code; a rerun of the same commit judges it again\)/);
  });

  it('hands a red own run back to its author, after one rerun', () => {
    const world = fakeWorld({ prs: [component(28)], ownCi: () => red(['MCP'], 4242), runJobs: setupFailed });
    assert.equal(land(world, ['28']), 1);
    assert.equal(called(world, 'mergePr').length, 0);
    const text = world.out.join('\n');
    assert.match(text, /ERROR PR #28 is red on its own CI, again after one rerun of the failed jobs:/);
    assert.match(text, /ERROR {3}MCP FAILURE https:\/\/github.com\/wlsdks\/ontology-atlas\/actions\/runs\/4242/);
  });

  it('hands back a ready pull request already red after its rerun, without waiting', () => {
    const world = fakeWorld({ prs: [component(29, { isDraft: false, statusCheckRollup: red(['Unit · Contract']) })] });
    world.deps.gh.readRunAttempt = () => 2;
    assert.equal(land(world, ['29']), 1);
    assert.equal(world.events.filter((e) => e === 'sleep').length, 0);
  });

  it('hands back an own run still red on a --flaky context after its one rerun', () => {
    const flaky = 'Playwright (chromium 1/3)';
    const world = fakeWorld({ prs: [component(30)], ownCi: () => red([flaky]) });
    assert.equal(land(world, ['30', `--flaky=${flaky}`]), 1);
    assert.equal(called(world, 'rerunFailed').length, 1);
    assert.deepEqual(merged(world), []);
  });

  describe('a red own run the runner failed gets one rerun of its failed jobs', () => {
    const flaky = 'Playwright (chromium 2/3)';

    it('reruns only the failed jobs once and merges when they pass on the same head', () => {
      const world = fakeWorld({ prs: [component(70)], ownCi: (n, reruns) => (reruns === 0 ? red([flaky], 501) : green()), runJobs: setupFailed });
      assert.equal(land(world, ['70']), 0);
      assert.deepEqual(called(world, 'rerunFailed').map(([, id]) => id), ['501']);
      assert.ok(world.out.some((line) => /PR #70 is red on Playwright \(chromium 2\/3\) at 70ccccccc, stopped before any step judged the code; re-running only the failed jobs of run 501 once on the same head/.test(line)));
      assert.equal(called(world, 'mergePr')[0][1], 70);
    });

    it('logs where the landing waited: its CI, then the rerun of the infrastructure failure', () => {
      const world = fakeWorld({ prs: [component(73)], ownCi: (n, reruns) => (reruns === 0 ? red(['MCP'], 504) : green()), runJobs: setupFailed });
      assert.equal(land(world, ['73']), 0);
      assert.equal(world.landings.length, 1);
      const [line] = world.landings;
      assert.equal(line.pr, 73);
      assert.equal(line.outcome, 'merged');
      assert.ok(line.waited['CI running'] > 0, JSON.stringify(line));
      assert.ok(line.waited['rerun of an infrastructure failure'] > 0, JSON.stringify(line));
      assert.ok(Date.parse(line.ended) > Date.parse(line.started));
    });

    it('hands it back after the one rerun fails too, never rerunning twice', () => {
      const world = fakeWorld({ prs: [component(71)], ownCi: () => red(['MCP'], 502), runJobs: setupFailed });
      assert.equal(land(world, ['71']), 1);
      assert.equal(called(world, 'rerunFailed').length, 1);
      assert.ok(world.out.some((line) => /ERROR PR #71 is red on its own CI, again after one rerun of the failed jobs:/.test(line)));
    });

    it('reruns a pull request that is already red when the lander arrives, then waits for it', () => {
      const world = fakeWorld({
        prs: [component(72, { isDraft: false, statusCheckRollup: red([flaky], 503) })],
        ownCi: (n, reruns) => (reruns === 0 ? red([flaky], 503) : green()),
        runJobs: setupFailed,
      });
      assert.equal(land(world, ['72']), 0);
      assert.equal(called(world, 'rerunFailed').length, 1);
      assert.equal(called(world, 'markReady').length, 0);
      assert.equal(called(world, 'mergePr')[0][1], 72);
    });

    it('hands it back at once, naming the red contexts, when GitHub refuses the rerun', () => {
      const world = fakeWorld({ prs: [component(74)], ownCi: () => red(['MCP'], 505), runJobs: setupFailed });
      let asked = 0;
      world.deps.gh.rerunFailed = () => { asked += 1; return false; };
      assert.equal(land(world, ['74']), 1);
      assert.equal(asked, 1, 'a refused rerun is not asked for again on every read');
      const text = world.out.join('\n');
      assert.match(text, /ERROR PR #74 is red on its own CI and was not rerun \(GitHub refused to rerun run 505\):/);
      assert.match(text, /ERROR {3}MCP FAILURE https:\/\/github.com\/wlsdks\/ontology-atlas\/actions\/runs\/505/);
      assert.ok(world.events.filter((e) => e === 'sleep').length <= 2);
    });

    it('asks for the rerun only once every job of that run has finished', () => {
      let reads = 0;
      const going = { name: 'Playwright (chromium 5/5)', status: 'IN_PROGRESS', conclusion: '', startedAt: '2026-09-26T10:00:00Z', detailsUrl: 'https://github.com/wlsdks/ontology-atlas/actions/runs/506/job/9' };
      const world = fakeWorld({
        prs: [component(75)],
        ownCi: (n, reruns) => {
          reads += 1;
          if (reruns > 0) return green();
          return reads < 3 ? [...red(['MCP'], 506), going] : red(['MCP'], 506);
        },
        runJobs: setupFailed,
      });
      let askedWhileGoing = false;
      const rerun = world.deps.gh.rerunFailed;
      world.deps.gh.rerunFailed = (id) => {
        askedWhileGoing ||= world.pulls.get(75).statusCheckRollup.some((r) => r.status === 'IN_PROGRESS');
        return rerun(id);
      };
      assert.equal(land(world, ['75']), 0);
      assert.equal(askedWhileGoing, false);
      assert.equal(called(world, 'rerunFailed').length, 1);
    });

    it('never reruns a run that was only cancelled, and stops when nothing replaces it', () => {
      const cancelled = () => REQUIRED_CONTEXTS.map((name) => ({ name, status: 'COMPLETED', conclusion: 'CANCELLED', startedAt: '2026-09-26T10:00:00Z', detailsUrl: 'https://github.com/wlsdks/ontology-atlas/actions/runs/509/job/1' }));
      const world = fakeWorld({ prs: [component(76)], ownCi: cancelled });
      assert.equal(land(world, ['76']), 1);
      assert.equal(called(world, 'rerunFailed').length, 0);
      assert.ok(world.out.some((line) => /stopped waiting for its own CI: its run on 76ccccccc was cancelled and nothing replaced it/.test(line)));
    });

    it('waits for the rerun of a job no runner took while its run goes on, and five minutes after it', () => {
      const result = (conclusion) => [...green(), { name: 'Test portable Rust crates on Linux', status: 'COMPLETED', conclusion, startedAt: '2026-09-26T10:00:00Z', detailsUrl: 'https://github.com/wlsdks/ontology-atlas/actions/runs/511/job/1' }];
      const landed = (goingReads, rerunReads) => {
        let reads = 0;
        const world = fakeWorld({
          prs: [component(78)],
          ownCi: () => result((reads += 1) > goingReads + rerunReads ? 'SUCCESS' : 'CANCELLED'),
          ownRuns: () => [{ id: 511, path: 'rust.yml', status: reads <= goingReads ? 'in_progress' : 'completed', conclusion: 'failure' }],
          jobs: () => 1,
        });
        return land(world, ['78']);
      };
      assert.equal(landed(40, 10), 0);
      assert.equal(landed(0, 14), 0);
      assert.equal(landed(0, 16), 1);
    });

    it('asks once per head even when the attempt still reads as the first', () => {
      const world = fakeWorld({ prs: [component(77)], ownCi: () => red(['MCP'], 510), runJobs: setupFailed });
      world.deps.gh.readRunAttempt = () => 1;
      assert.equal(land(world, ['77']), 1);
      assert.equal(called(world, 'rerunFailed').length, 1);
      assert.ok(world.out.some((line) => /again after one rerun of the failed jobs/.test(line)));
    });

    it('reruns nothing when any of the red runs was rerun already', () => {
      const rollup = REQUIRED_CONTEXTS.map((name) => ({
        name,
        status: 'COMPLETED',
        conclusion: name === 'MCP' || name === 'Unit · Contract' ? 'FAILURE' : 'SUCCESS',
        startedAt: '2026-09-26T10:00:00Z',
        detailsUrl: `https://github.com/wlsdks/ontology-atlas/actions/runs/${name === 'MCP' ? 507 : 508}/job/1`,
      }));
      const world = fakeWorld({ prs: [component(78, { isDraft: false, statusCheckRollup: rollup })], runJobs: setupFailed });
      world.deps.gh.readRunAttempt = (id) => (String(id) === '507' ? 2 : 1);
      assert.equal(land(world, ['78']), 1);
      assert.equal(called(world, 'rerunFailed').length, 0);
      assert.ok(world.out.some((line) => /was not rerun \(its run was rerun already\)/.test(line)));
    });

    it('does not rerun a run someone already reran, or one whose attempt it cannot read', () => {
      for (const attempt of [2, null]) {
        const world = fakeWorld({ prs: [component(73, { isDraft: false, statusCheckRollup: red([flaky], 504) })] });
        world.deps.gh.readRunAttempt = () => attempt;
        assert.equal(land(world, ['73']), 1, String(attempt));
        assert.equal(called(world, 'rerunFailed').length, 0, String(attempt));
      }
    });
  });

  describe('waiting for its own CI', () => {
    const running = () => REQUIRED_CONTEXTS.map((name) => ({ name, status: 'IN_PROGRESS', conclusion: '', startedAt: '2026-09-26T10:01:00Z' }));
    const sleeps = (world) => world.events.filter((e) => e === 'sleep').length;

    it('stops when GitHub refuses to mark the draft ready', () => {
      const world = fakeWorld({ prs: [component(60)] });
      world.deps.gh.markReady = () => false;
      assert.equal(land(world, ['60']), 1);
      assert.ok(world.out.some((line) => /ERROR PR #60 stopped waiting for its own CI: GitHub refused to mark it ready/.test(line)));
      assert.equal(sleeps(world), 0);
    });

    it('stops at once when the pull request is closed meanwhile', () => {
      const world = fakeWorld({ prs: [component(61)], onOwnCiRead: (pr) => { pr.state = 'CLOSED'; } });
      assert.equal(land(world, ['61']), 1);
      assert.ok(world.out.some((line) => /ERROR PR #61 stopped waiting for its own CI: it is closed now/.test(line)));
      assert.equal(sleeps(world), 1);
    });

    it('stops when the pull request is turned back into a draft, and merges nothing', () => {
      const world = fakeWorld({ prs: [component(62)], onOwnCiRead: (pr) => { pr.isDraft = true; } });
      assert.equal(land(world, ['62']), 1);
      assert.ok(world.out.some((line) => /it was turned back into a draft while its CI ran/.test(line)));
      assert.equal(called(world, 'mergePr').length, 0);
    });

    it('asks GitHub again only once when no run ever reports', () => {
      const world = fakeWorld({ prs: [component(63)], ownCi: () => [] });
      assert.equal(land(world, ['63']), 1);
      assert.equal(called(world, 'markDraft').length, 1);
      assert.ok(world.out.some((line) => /no run reported Types · Lint · Docs, .*, though GitHub was asked twice/.test(line)));
    });

    it('gives up at the deadline without merging', () => {
      const world = fakeWorld({ prs: [component(64)], ownCi: running });
      assert.equal(land(world, ['64', '--timeout-minutes=2']), 1);
      assert.ok(world.out.some((line) => /ERROR PR #64 stopped waiting for its own CI: its CI gave no verdict within 2 minutes/.test(line)));
      assert.equal(called(world, 'mergePr').length, 0);
    });

    it('follows a push made while it waits and merges the new head', () => {
      const moved = 'f'.repeat(40);
      const world = fakeWorld({ prs: [component(65)], onOwnCiRead: (pr, reads) => { if (reads === 1) pr.headRefOid = moved; } });
      assert.equal(land(world, ['65']), 0);
      assert.ok(world.out.some((line) => /PR #65's head moved to fffffffff; waiting for that push's CI/.test(line)));
      assert.equal(called(world, 'mergePr')[0][2].sha, moved);
    });
  });

  it('waits for a ready run before `Required checks` exists, then merges', () => {
    const run = (name, status, conclusion = '') => ({ name, status, conclusion, workflowName: 'Checks', startedAt: '2026-09-26T10:01:00Z' });
    const midRun = [run('Check impact plan', 'COMPLETED', 'SUCCESS'), run('MCP', 'IN_PROGRESS'), run('Types · Lint · Docs', 'IN_PROGRESS')];
    const finished = [run('Check impact plan', 'COMPLETED', 'SUCCESS'), run('MCP', 'COMPLETED', 'SUCCESS'), run('Types · Lint · Docs', 'COMPLETED', 'SUCCESS'), run('Required checks', 'COMPLETED', 'SUCCESS')];
    const world = fakeWorld({
      prs: [component(30, { isDraft: false, statusCheckRollup: midRun, ownCiPolls: 0, files: ['pnpm-lock.yaml'] })],
      ownCi: () => finished,
    });
    world.deps.gh.readRequiredContexts = () => ({ contexts: ['Required checks'], failure: null });
    assert.equal(land(world, ['30']), 0);
    assert.ok(world.out.some((line) => /waiting for PR #30's own CI on \w+/.test(line)));
    assert.equal(called(world, 'markReady').length, 0);
    assert.equal(called(world, 'mergePr')[0][1], 30);
  });

  /** CodeQL's own check while its languages are still analysed, as GitHub reported it on #5116. */
  const NEUTRAL_CODEQL = { name: 'CodeQL', status: 'COMPLETED', conclusion: 'NEUTRAL', startedAt: '2026-09-26T10:00:00Z', completedAt: '2026-09-26T10:00:03Z', detailsUrl: 'https://github.com/o/r/runs/1' };

  it('waits for CodeQL while it reports neutral', () => {
    let reads = 0;
    const analysing = () => [{ id: 9, name: 'CodeQL', status: (reads += 1) < 6 ? 'in_progress' : 'completed', conclusion: null }];
    const world = fakeWorld({ prs: [ready(25, { statusCheckRollup: [...green(), NEUTRAL_CODEQL], ownCiPolls: 0 })], ownRuns: analysing, ownCi: () => [...green(), NEUTRAL_CODEQL] });
    assert.equal(land(world, ['25']), 0);
    assert.ok(reads >= 6, 'neutral passed only once the analysis had ended');
  });

  it('marks a draft ready whatever its checks show, and does not judge the new run by them', () => {
    for (const shown of [[...DRAFT_ROLLUP, NEUTRAL_CODEQL], red(['MCP'])]) {
      // The aggregate's old red stays the newest of its name until the new run ends.
      let reads = 0;
      const ownRuns = () => [{ id: 9, name: 'Checks', status: reads < 4 ? 'in_progress' : 'completed', conclusion: null }];
      const world = fakeWorld({ prs: [component(27, { statusCheckRollup: shown })], ownRuns, ownCi: () => ((reads += 1) < 4 ? shown : green()), runJobs: testFailed });
      assert.equal(land(world, ['27']), 0);
      assert.equal(called(world, 'markReady').length, 1);
      assert.equal(called(world, 'mergePr')[0][1], 27);
    }
  });

  it('stops when its pull request turns out to conflict, since GitHub then runs nothing', () => {
    const world = fakeWorld({ prs: [component(20)], onOwnCiRead: (pr) => { pr.mergeable = 'CONFLICTING'; } });
    assert.equal(land(world, ['20']), 1);
    assert.ok(world.out.some((line) => /stopped waiting for its own CI: it conflicts with main/.test(line)));
  });
});

describe('main requires only `Required checks`, an aggregate that reads the lanes', () => {
  // Today's protection (`required_status_checks` of main): one context, whose one step reads the
  // lanes' results. The lanes it reads decide a rerun; it does not.
  const AGGREGATE = ['Required checks'];
  const at = (runId, job) => `https://github.com/wlsdks/ontology-atlas/actions/runs/${runId}/job/${job}`;
  const liveRed = (runId) => [
    { name: 'Required checks', status: 'COMPLETED', conclusion: 'FAILURE', startedAt: '2026-12-20T10:00:00Z', detailsUrl: at(runId, 2) },
    { name: 'MCP', status: 'COMPLETED', conclusion: 'FAILURE', startedAt: '2026-12-20T10:00:00Z', detailsUrl: at(runId, 3) },
    { name: 'Types · Lint · Docs', status: 'COMPLETED', conclusion: 'SUCCESS', startedAt: '2026-12-20T10:00:00Z', detailsUrl: at(runId, 4) },
  ];
  const liveGreen = () => [{ name: 'Required checks', status: 'COMPLETED', conclusion: 'SUCCESS', startedAt: '2026-12-20T10:00:00Z' }];
  const liveJobs = (step) => () => [
    { id: 2, name: 'Required checks', status: 'completed', conclusion: 'failure', runner_name: 'r', steps: 3, stopped_steps: ['Require every lane'] },
    { id: 3, name: 'MCP', status: 'completed', conclusion: 'failure', runner_name: 'r', steps: 9, stopped_steps: [step] },
    { id: 4, name: 'Types · Lint · Docs', status: 'completed', conclusion: 'success', runner_name: 'r', steps: 12, stopped_steps: [] },
  ];
  const world = (step, runId) => {
    const made = fakeWorld({ prs: [component(4400)], ownCi: (n, reruns) => (reruns === 0 ? liveRed(runId) : liveGreen()), runJobs: liveJobs(step) });
    made.deps.gh.readRequiredContexts = () => ({ contexts: AGGREGATE, failure: null });
    return made;
  };

  it('reruns its own run once when the lane behind the aggregate failed at Install dependencies', () => {
    const setup = world('Install dependencies', 601);
    assert.equal(land(setup, ['4400']), 0);
    assert.deepEqual(called(setup, 'rerunFailed').map(([, id]) => String(id)), ['601']);
    assert.equal(called(setup, 'mergePr')[0][1], 4400);
  });

  it('hands it back without a rerun when that lane failed at a test step', () => {
    const tested = world('Run affected MCP boundary evidence', 602);
    assert.equal(land(tested, ['4400']), 1);
    assert.equal(called(tested, 'rerunFailed').length, 0);
    assert.match(tested.out.join('\n'), /was not rerun \(it failed at Run affected MCP boundary evidence, which judges the code/);
  });

  it('reruns a lane named --flaky without naming the aggregate', () => {
    const flaky = world('Run affected MCP boundary evidence', 603);
    assert.equal(land(flaky, ['4400', '--flaky=MCP']), 0);
    assert.equal(called(flaky, 'rerunFailed').length, 1);
  });
});

describe('the tests a head behind main shares with main', () => {
  /** Stands in for the contract run, which a planted repository does not hold. */
  const CONTRACTS_PASS = [['node', ['-e', '']]];
  const setup = () => {
    const root = mkdtempSync(join(tmpdir(), 'atlas-shared-'));
    const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    git('init', '-q', '-b', 'main');
    git('config', 'user.name', 'Lander');
    git('config', 'user.email', 'lander@example.com');
    mkdirSync(join(root, 'scripts'));
    writeFileSync(join(root, 'scripts/a.mjs'), 'export const a = 1;\n');
    writeFileSync(join(root, 'scripts/b.mjs'), 'export const b = 2;\n');
    writeFileSync(join(root, 'scripts/c.mjs'), 'export const c = 3;\n');
    writeFileSync(join(root, 'scripts/both.test.mjs'), [
      "import assert from 'node:assert/strict';",
      "import { test } from 'node:test';",
      "import { a } from './a.mjs';",
      "import { b } from './b.mjs';",
      "test('a and b agree', () => assert.equal(a + 1, b));",
      '',
    ].join('\n'));
    writeFileSync(join(root, 'scripts/c.test.mjs'), "import { test } from 'node:test';\nimport { c } from './c.mjs';\ntest('c', () => { if (c !== 3) throw new Error('c'); });\n");
    writeFileSync(join(root, '.gitignore'), 'node_modules\n');
    git('add', '.');
    git('commit', '-qm', 'chore: base');
    mkdirSync(join(root, 'node_modules'));
    const commit = (branch, from, file, text) => {
      git('switch', '-q', '-c', branch, from);
      writeFileSync(join(root, file), text);
      git('commit', '-qam', `feat: ${branch}`);
      return git('rev-parse', 'HEAD');
    };
    return { root, git, commit };
  };

  it('runs on the trial merge only the test reaching both sides, and fails when they disagree', () => {
    const { root, commit } = setup();
    try {
      const main = commit('next', 'main', 'scripts/b.mjs', 'export const b = 3;\n');
      const head = commit('feature', 'main', 'scripts/a.mjs', 'export const a = 2;\n');
      const lines = [];
      const passed = runSharedTests({ repo: root, main, head, prFiles: ['scripts/a.mjs'], mainFiles: ['scripts/b.mjs'], contractCommands: CONTRACTS_PASS, log: (l) => lines.push(l) });
      assert.equal(passed.state, 'passed', JSON.stringify(passed));
      assert.equal(passed.count, 1);
      assert.match(passed.command, /node --test scripts\/both\.test\.mjs$/);
      const broken = commit('broken', 'main', 'scripts/a.mjs', 'export const a = 5;\n');
      const failed = runSharedTests({ repo: root, main, head: broken, prFiles: ['scripts/a.mjs'], mainFiles: ['scripts/b.mjs'], contractCommands: CONTRACTS_PASS, log: (l) => lines.push(l) });
      assert.equal(failed.state, 'failed');
      assert.match(failed.detail, /exit 1/);
      const apart = { repo: root, main, head, prFiles: ['scripts/c.mjs'], mainFiles: ['scripts/b.mjs'] };
      assert.deepEqual([runSharedTests({ ...apart, contractCommands: CONTRACTS_PASS })].map(({ state, count }) => [state, count]), [['passed', 0]]);
      const broke = runSharedTests({ ...apart, contractCommands: [['node', ['-e', "const read = (file) => require('node:fs').readFileSync(file, 'utf8'); process.exit(read('scripts/a.mjs').includes('2') && read('scripts/b.mjs').includes('3') ? 1 : 0)"]]] });
      assert.equal(broke.state, 'failed', 'a contract that reads the merged tree from disk fails it, though nothing imports it');
      assert.equal(execFileSync('git', ['worktree', 'list'], { cwd: root, encoding: 'utf8' }).trim().split('\n').length, 1, 'every trial worktree is removed');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('blames only what fails twice and differs from what main alone fails here', () => {
    const { root, commit } = setup();
    try {
      const main = commit('next', 'main', 'scripts/b.mjs', 'export const b = 3;\n');
      const head = commit('feature', 'main', 'scripts/a.mjs', 'export const a = 2;\n');
      const lines = [];
      const run = (script) => runSharedTests({ repo: root, main, head, prFiles: ['scripts/c.mjs'], mainFiles: ['scripts/b.mjs'], contractCommands: [['node', ['-e', script]], ['node', ['-e', 'console.log(1)']]], log: (line) => lines.push(line) });
      const flag = JSON.stringify(join(root, 'node_modules/once'));
      assert.deepEqual([run(`const fs = require('node:fs'); if (!fs.existsSync(${flag})) { fs.writeFileSync(${flag}, ''); console.log(' FAIL  src/a.test.ts > waits' + '\\n ✓ fine'); process.exit(1); }`)].map(({ state, failsOnMain }) => [state, failsOnMain]), [['passed', []]]);
      const unsteady = lines.findIndex((line) => /passed the second time, so it is unsteady/.test(line));
      assert.deepEqual(lines.slice(unsteady - 1, unsteady), ['   FAIL  src/a.test.ts > waits'], 'the log keeps which test was unsteady, and nothing that passed');

      const local = run("console.log('✓ fine ' + Date.now()); console.error(process.cwd() + ' has no fonts (' + process.pid % 9 + 'ms)'); process.exit(1)");
      assert.deepEqual([local.state, local.failsOnMain.length, local.detail], ['passed', 1, 'every other command exited 0']);

      const worse = run("console.error('violations: ' + require('node:fs').readFileSync('scripts/a.mjs', 'utf8')); process.exit(1)");
      assert.equal(worse.state, 'failed');
      assert.match(worse.detail, /exit 1; main alone fails it here too, but not with the same words/);
      assert.equal(run('process.exit(1)').state, 'failed', 'a failure without a word cannot be compared');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("clears the folder a killed landing left, and not one of a landing that still runs", () => {
    const { root, commit } = setup();
    const { pid: ended } = spawnSync(process.execPath, ['-e', '']);
    const [left, going] = [ended, process.pid].map((pid) => mkdtempSync(join(tmpdir(), `atlas-trial-merge-${pid}-`)));
    try {
      const main = commit('next', 'main', 'scripts/b.mjs', 'export const b = 3;\n');
      const head = commit('feature', 'main', 'scripts/a.mjs', 'export const a = 2;\n');
      execFileSync('git', ['worktree', 'add', '-q', '--detach', join(left, 'tree'), main], { cwd: root });
      assert.equal(runSharedTests({ repo: root, main, head, prFiles: ['scripts/c.mjs'], mainFiles: ['scripts/b.mjs'], contractCommands: CONTRACTS_PASS }).state, 'passed');
      assert.deepEqual([left, going].map((folder) => existsSync(folder)), [false, true]);
      assert.equal(execFileSync('git', ['worktree', 'list'], { cwd: root, encoding: 'utf8' }).trim().split('\n').length, 1);
    } finally {
      for (const folder of [root, left, going]) rmSync(folder, { recursive: true, force: true });
    }
  });

  it('runs every contract, and the unit and node tests that reach both sides', () => {
    const reach = { testsReaching: (paths) => (paths.includes('src/a.ts')
      ? { unit: ['src/a.test.ts', 'src/ab.test.ts'], perf: [] }
      : { unit: ['src/ab.test.ts'], perf: ['src/p.perf.test.ts'] }) };
    const nodeTests = [['scripts/n.test.mjs', new Set(['scripts/n.test.mjs', 'src/a.ts', 'scripts/m.mjs'])], ['scripts/o.test.mjs', new Set(['src/a.ts'])]];
    const plan = sharedTestPlan({ reach, nodeTests, prFiles: ['src/a.ts'], mainFiles: ['scripts/m.mjs'] });
    assert.deepEqual(plan, { unit: ['src/ab.test.ts'], node: ['scripts/n.test.mjs'] });
    const lines = (shared) => sharedTestCommands(shared).map(([program, args]) => [program, ...args].join(' '));
    const always = ['pnpm exec vitest run tests/contract'];
    assert.deepEqual(lines(plan), [...always, 'pnpm exec vitest run src/ab.test.ts', 'node --test scripts/n.test.mjs']);
    assert.deepEqual(lines({ unit: [], node: [] }), always);
    const typed = sharedTestCommands({ unit: [], node: [], typecheck: true }).map(([program, args]) => [program, ...args].join(' '));
    assert.deepEqual(typed.slice(1), ['tsconfig.app.json', 'tsconfig.node.json', 'tsconfig.test.json'].map((project) => `pnpm exec tsc -p ${project} --incremental false`));
  });

  describe('the type check on the trial merge', () => {
    const FAIL = [['node', ['-e', 'process.exit(2)']]];
    const PASS = [['node', ['-e', '']]];
    const typedRepo = () => {
      const { root, git, commit } = setup();
      mkdirSync(join(root, 'src'));
      writeFileSync(join(root, 'tsconfig.base.json'), JSON.stringify({ compilerOptions: { paths: { '@/*': ['./*'] } } }));
      writeFileSync(join(root, 'src/a.ts'), 'export const a = (x: number): number => x;\n');
      writeFileSync(join(root, 'src/c.ts'), 'export const c = 1;\n');
      const locked = "lockfileVersion: '9.0'\n";
      writeFileSync(join(root, 'pnpm-lock.yaml'), locked);
      mkdirSync(join(root, 'node_modules/.pnpm'));
      writeFileSync(join(root, 'node_modules/.pnpm/lock.yaml'), locked);
      git('add', '.');
      git('commit', '-qm', 'chore: typed base');
      const main = commit('typed-main', 'main', 'src/a.ts', 'export const a = (x: string): string => x;\n');
      git('switch', '-q', '-c', 'typed-head', 'main');
      writeFileSync(join(root, 'src/b.ts'), "import { a } from '@/src/a';\nexport const b = a(1);\n");
      git('add', 'src/b.ts');
      git('commit', '-qm', 'feat: call a');
      const head = git('rev-parse', 'HEAD');
      const disjoint = commit('typed-apart', 'main', 'src/c.ts', 'export const c = 2;\n');
      git('switch', '-q', 'main');
      return { root, main, head, disjoint };
    };

    it('runs when its TypeScript imports a file main changed, and a failure fails them', () => {
      const { root, main, head } = typedRepo();
      try {
        const lines = [];
        const failed = runSharedTests({ repo: root, main, head, prFiles: ['src/b.ts'], mainFiles: ['src/a.ts'], typecheckCommands: FAIL, contractCommands: CONTRACTS_PASS, log: (l) => lines.push(l) });
        assert.equal(failed.state, 'failed', JSON.stringify(failed));
        assert.equal(failed.count, 0);
        assert.equal(failed.typecheck, "its TypeScript imports main's src/a.ts");
        assert.match(failed.command, /node -e 'process\.exit\(2\)'$/);
        assert.ok(lines.some((l) => /shared tests: type check, because its TypeScript imports main's src\/a\.ts/.test(l)));
        assert.ok(lines.some((l) => /shared tests: node -e process\.exit\(2\): exit 2/.test(l)), lines.join('\n'));
        const reverse = runSharedTests({ repo: root, main: head, head: main, prFiles: ['src/a.ts'], mainFiles: ['src/b.ts'], typecheckCommands: PASS, contractCommands: CONTRACTS_PASS });
        assert.deepEqual([reverse.state, reverse.typecheck], ['passed', "main's TypeScript imports its src/a.ts"]);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });

    it('skips the type check when neither side imports what the other changed', () => {
      const { root, main, disjoint } = typedRepo();
      try {
        const untyped = runSharedTests({ repo: root, main, head: disjoint, prFiles: ['src/c.ts'], mainFiles: ['src/a.ts'], typecheckCommands: FAIL, contractCommands: CONTRACTS_PASS });
        assert.deepEqual([untyped.state, untyped.typecheck], ['passed', null]);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });

    it("installs the trial merge's own packages when the checkout installed others or none, and gives no verdict when it cannot", () => {
      const { root, main, head } = typedRepo();
      try {
        const run = (install) => runSharedTests({
          repo: root, main, head, prFiles: ['src/b.ts'], mainFiles: ['src/a.ts'], typecheckCommands: PASS, install,
          contractCommands: [['node', ['-e', "require('node:fs').accessSync('node_modules/own')"]]],
        });
        const OWN = ['node', ['-e', "require('node:fs').mkdirSync('node_modules/own', { recursive: true })"]];
        writeFileSync(join(root, 'node_modules/.pnpm/lock.yaml'), "lockfileVersion: '9.0'\nolder: true\n");
        assert.equal(run(OWN).state, 'passed', 'a checkout that pulled a lockfile and installed nothing lends no packages');
        const failed = run(['node', ['-e', "console.error('registry is down'); process.exit(1)"]]);
        assert.deepEqual([failed.state, failed.detail], ['error', 'its packages could not be installed (registry is down)']);
        rmSync(join(root, 'node_modules'), { recursive: true });
        assert.equal(run(OWN).state, 'passed');
        assert.equal(execFileSync('git', ['worktree', 'list'], { cwd: root, encoding: 'utf8' }).trim().split('\n').length, 1, 'the trial worktree is removed');
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });
  });
});

describe('the fast checks before a landing spends CI', () => {
  const FAILED = { state: 'failed', seconds: 21, commands: ['pnpm knip'], unfinished: [], onMain: [], failures: [{ name: 'pnpm knip', lines: ['[dead-code] ratchet addition: scripts/x.mjs:y'] }] };
  const spent = (world) => ['markReady', 'comment', 'mergePr'].flatMap((name) => called(world, name));

  for (const [title, argv, extra] of [
    ['a draft about to run its own CI', ['11'], {}],
    ['`pnpm pr:ci`', ['--ci', '11'], {}],
    ['a draft behind main', ['11'], { mainMoves: () => ['src/change-11.ts'] }],
  ]) {
    it(`refuse ${title}, and touch nothing on GitHub`, () => {
      const world = fakeWorld({ prs: [component(11)], fastChecks: () => FAILED, ...extra });
      assert.equal(runPrLand(argv, world.io, () => world.deps), 1, world.out.join('\n'));
      assert.deepEqual(spent(world), []);
      assert.match(said(world), /PR #11 fails a fast check that passes on main \(21 s\)/);
      assert.match(said(world), /\$ pnpm knip\n.*\[dead-code\] ratchet addition/);
    });
  }

  it('let the landing go on when they pass, give no verdict or break, saying so in one line', () => {
    for (const [fastChecks, line] of [
      [() => ({ state: 'passed', seconds: 20, commands: ['pnpm knip', 'pnpm test:x'], unfinished: [], onMain: [], failures: [] }), /fast checks: 2 run in 20 s, none refuses/],
      [() => ({ state: 'skipped', seconds: 3, detail: 'pnpm install: exit 1' }), /gave no verdict \(pnpm install: exit 1\) after 3 s; going on/],
      [() => { throw new Error('no such file'); }, /gave no verdict \(no such file\)/],
    ]) {
      const world = fakeWorld({ prs: [component(11)], fastChecks });
      assert.equal(runPrLand(['11'], world.io, () => world.deps), 0, world.out.join('\n'));
      assert.equal(world.pulls.get(11).state, 'MERGED');
      assert.equal(world.out.filter((text) => line.test(text)).length, 1, world.out.join('\n'));
    }
  });

  it('do not run for a pull request whose CI was asked for already', () => {
    const world = fakeWorld({ prs: [ready(11)], fastChecks: () => FAILED });
    assert.equal(land(world, ['11']), 0);
    assert.equal(called(world, 'fastChecks').length, 0);
  });

  it("select only the plan's lanes that read files, those first, or are Node's own tests", () => {
    const scripts = {
      'test:quick': 'node --test scripts/a.test.mjs', 'test:both': 'pnpm test:quick && node --test scripts/b.test.mjs',
      'test:desktop:bridge': 'pnpm exec vitest run src/a && node scripts/ci/rust-test.mjs --workspace', 'rust:test': 'node scripts/ci/rust-test.mjs',
      'test:desktop:check': 'node --test scripts/slow.test.mjs', 'test:vault:audit': 'node --test scripts/program.test.mjs', typecheck: 'tsc -b',
      'docs:move': 'node scripts/docs/move-doc.mjs', 'decisions:check': 'node scripts/records/check-decision-record.mjs',
      'test:sleeps': 'node --test scripts/quality/sleeps.test.mjs', 'sleeps:check': 'node scripts/quality/sleeps.mjs',
      'vault:audit': 'node scripts/vault/audit.mjs',
    };
    const reads = ["pnpm decisions:check -- --base='abc'", 'pnpm docs:move -- --check'];
    const kept = ['pnpm test:quick', 'pnpm test:both', 'pnpm exec node --test scripts/c.test.mjs', 'node --test scripts/d.test.mjs', 'pnpm test:sleeps && pnpm sleeps:check'];
    assert.deepEqual(fastGates([
      ...kept, ...reads, 'pnpm vault:audit', 'pnpm sleeps:check && pnpm vault:audit', 'pnpm typecheck', 'pnpm test:desktop:bridge', 'pnpm rust:test', 'pnpm test:quick && pnpm rust:test', 'pnpm test:desktop:check',
      'pnpm test:vault:audit', 'pnpm unknown', 'cargo test -p x', 'pnpm exec playwright test tests/e2e/a.spec.ts',
    ], scripts), [...reads, ...kept]);
  });

  describe('on a real trial merge', () => {
    const KNIP = { name: 'pnpm knip', run: 'node knip.mjs', analyzerFailed: 2 };
    const planted = (callback) => {
      const root = mkdtempSync(join(tmpdir(), 'atlas-fast-'));
      const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
      const commit = (branch, from, files) => {
        git('switch', '-q', '-c', branch, ...(from ? [from] : []));
        for (const [name, text] of Object.entries(files)) writeFileSync(join(root, name), text);
        git('add', '.');
        git('commit', '-qm', `chore: ${branch}`);
        return git('rev-parse', 'HEAD');
      };
      try {
        git('init', '-q', '-b', 'start');
        git('config', 'user.name', 'Lander');
        git('config', 'user.email', 'lander@example.com');
        const main = commit('main', null, { 'knip.mjs': 'process.exit(0);\n', 'other.mjs': 'process.exit(0);\n' });
        const check = (head, extra = {}) => runFastChecks({ repo: root, main, head, setup: [], plan: () => ['node other.mjs'], knip: KNIP, ...extra });
        callback({ root, commit, main, check, runs: () => git('worktree', 'list').split('\n').length });
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    };
    const failing = 'console.error("ratchet addition: x"); process.exit(1);\n';

    it('refuse a check the change breaks, with its last lines, and remove the worktree', () => planted(({ commit, main, check, runs }) => {
      const head = commit('broken', main, { 'knip.mjs': failing });
      const result = check(head);
      assert.equal(result.state, 'failed', JSON.stringify(result));
      assert.deepEqual(result.failures, [{ name: 'pnpm knip', lines: ['ratchet addition: x'] }]);
      assert.equal(runs(), 1);
      assert.equal(check(head, { accepted: ['pnpm knip'] }).state, 'passed', '--allow-failing leaves a named check out');
    }));

    it('hold nothing for a check main fails too', () => planted(({ commit, main, check }) => {
      const redMain = commit('red-main', main, { 'knip.mjs': failing });
      const result = check(commit('fine', redMain, { 'new.txt': 'new' }), { main: redMain });
      assert.deepEqual([result.state, result.onMain], ['passed', ['pnpm knip']]);
    }));

    it('run a clean tree once, and never keep a pass that left a check out of time', () => planted(({ commit, main, check }) => {
      const slow = commit('slow', main, { 'other.mjs': 'setTimeout(() => {}, 60_000);\n' });
      for (let run = 0; run < 2; run += 1) {
        const late = check(slow, { budgetMs: 1500 });
        assert.deepEqual([late.state, late.unfinished], ['passed', ['node other.mjs']]);
      }
      const clean = commit('clean', main, { 'new.txt': 'new' });
      assert.deepEqual([check(clean).state, check(clean).state], ['passed', 'reused']);
    }));

    it('give no verdict when packages, the analyzer or a program is missing, or the head conflicts', () => planted(({ commit, main, check }) => {
      const fine = commit('fine', main, { 'new.txt': 'new' });
      assert.match(check(fine, { setup: [['node', ['-e', 'process.exit(1)']]] }).detail, /^node -e: exit 1$/);
      assert.deepEqual(check(fine, { plan: () => ['atlas-no-such-program'] }).unfinished, ['atlas-no-such-program']);
      assert.deepEqual(check(commit('analyzer', main, { 'knip.mjs': 'process.exit(2);\n' })).unfinished, ['pnpm knip']);
      const other = commit('other-side', main, { 'knip.mjs': 'process.exit(0); // one\n' });
      const conflicting = commit('this-side', main, { 'knip.mjs': 'process.exit(0); // two\n' });
      assert.deepEqual([check(conflicting, { main: other }).state], ['skipped']);
    }));

    it('compare added lines with the main they merge onto, not with whatever `origin/main` names', () => planted(({ commit, main, check }) => {
      const head = commit('adds', main, { 'other.mjs': `process.exit(process.env.DECISION_BASE_REF === '${main}' ? 0 : 1);\n` });
      assert.equal(check(head).state, 'passed');
    }));

    it('cannot start a Rust build', () => planted(({ commit, main, check }) => {
      const head = commit('builds', main, { 'other.mjs': "import { spawnSync } from 'node:child_process';\nconst run = spawnSync('cargo', ['--version'], { encoding: 'utf8' });\nprocess.exit(run.status === 1 && /build no Rust/.test(run.stderr) ? 0 : 1);\n" });
      assert.deepEqual([check(head).state, check(head).state], ['passed', 'reused']);
    }));
  });
});

describe('the branch on GitHub after its merge', () => {
  it('goes only while it ends at the merged commit, and is named when a push arrived meanwhile', () => {
    const root = mkdtempSync(join(tmpdir(), 'pr-land-branch-'));
    const git = (...args) => execFileSync('git', args, { cwd: join(root, 'clone'), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    try {
      execFileSync('git', ['init', '-q', '--bare', join(root, 'origin')]);
      execFileSync('git', ['clone', '-q', join(root, 'origin'), join(root, 'clone')], { stdio: 'ignore' });
      const commit = (name) => (git('commit', '-q', '--allow-empty', '-m', name), git('rev-parse', 'HEAD'));
      const merged = commit('merged');
      git('push', '-q', 'origin', 'HEAD:refs/heads/feat/x', 'HEAD:refs/heads/feat/y');
      const later = commit('later');
      git('push', '-q', 'origin', 'HEAD:refs/heads/feat/y');
      const { deleteBranch } = createGit(join(root, 'clone'));
      assert.equal(deleteBranch('feat/x', merged), null);
      assert.equal(deleteBranch('feat/x', merged), null, 'GitHub may have deleted it already');
      assert.equal(deleteBranch('feat/y', merged), `a push moved it to ${later.slice(0, 9)}, which is not merged`);
      assert.equal(git('ls-remote', 'origin'), `${later}\trefs/heads/feat/y`);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('is named in the log when it stays', () => {
    const world = fakeWorld({ prs: [ready(58)] });
    world.deps.git.deleteBranch = () => 'a push moved it to fffffffff, which is not merged';
    assert.equal(land(world, ['58']), 0);
    assert.match(said(world), /kept feat\/change-58 on GitHub: a push moved it to fffffffff/);
  });
});

describe('the merge GitHub is asked for', () => {
  it('is a merge commit of exactly the head CI measured, and says why GitHub refused it', () => {
    const calls = [];
    const github = createGithub('owner/repo', (args) => (calls.push(args), '{"merged":true}'));
    assert.equal(github.mergePr(7, { sha: 'abc', title: 'feat: a (#7)' }).ok, true);
    assert.deepEqual(calls[0].filter((arg) => arg.includes('=')), ['merge_method=merge', 'sha=abc', 'commit_title=feat: a (#7)']);
    const refusing = createGithub('owner/repo', () => ({ failed: true, output: 'Head branch was modified' }));
    assert.deepEqual(refusing.mergePr(7, { sha: 'abc', title: 't' }), { ok: false, detail: 'Head branch was modified' });
  });
});
