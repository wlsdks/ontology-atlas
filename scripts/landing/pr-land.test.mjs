import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import '../lib/test-git/own-git-config.mjs';
import { FAST_LOCK_REF, LEASE_MINUTES, LOCK_REF, lockTrains } from '../lib/landing/pr-land/landing-lock.mjs';
import { REQUIRED_CONTEXTS, DRAFT_ROLLUP, UNACQUIRED_CHECK, UNACQUIRED_RUN_ID, UNACQUIRED_RUN_JOBS, UNACQUIRED_WINDOWS_JOBS, green, red, unacquired } from '../lib/landing/pr-land/recorded-rollup.mjs';
import { component, fakeWorld, runConductor, called } from '../lib/landing/pr-land/fake-github.mjs';
import { fastGates, runFastChecks } from '../lib/landing/pr-land/fast-checks.mjs';
import { createGithub } from '../lib/landing/pr-land/github-cli.mjs';
import { runSharedTests, sharedTestCommands, sharedTestPlan } from '../lib/landing/pr-land/shared-tests.mjs';
import { runPrLand } from './pr-land.mjs';
import { EJECTED_MARKER, LANDED_MARKER, QUEUE_LABEL, RED_CLOSE_PREFIX } from '../lib/landing/landing-train.mjs';

/** A red run's jobs, every check's job stopped at `step`: `red()` names job 1 for each context. */
const stoppedAt = (step) => () => [{ id: 1, name: 'MCP', status: 'completed', conclusion: 'failure', runner_name: 'r', steps: 9, stopped_steps: [step] }];
/** The runner, not the code: the dependency install failed. */
const setupFailed = stoppedAt('Install dependencies');
/** The code: a test step failed. */
const testFailed = stoppedAt('Run affected MCP boundary evidence');

describe('the conductor runs trains', () => {
  for (const mode of ['train', 'fast']) {
  it(`retains ten original commit identities, messages and authors through real Git ${mode} integration`, () => {
    const root = mkdtempSync(join(tmpdir(), 'atlas-history-'));
    const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    try {
      git('init', '-b', 'main');
      git('config', 'user.name', 'Conductor');
      git('config', 'user.email', 'conductor@example.com');
      writeFileSync(join(root, 'base.txt'), 'base');
      git('add', 'base.txt');
      git('commit', '-m', 'chore: base');
      const base = git('rev-parse', 'HEAD');
      git('switch', '-c', 'feat/original');
      const originals = [];
      for (let i = 1; i <= 10; i += 1) {
        writeFileSync(join(root, 'work.txt'), String(i));
        git('add', 'work.txt');
        git('-c', `user.name=Author ${i}`, '-c', `user.email=author${i}@example.com`, 'commit', '-m', `feat: original step ${i}`, '-m', `Evidence for step ${i}.`);
        originals.push(git('show', '-s', '--format=%H%x00%B%x00%an%x00%ae', 'HEAD'));
      }
      const head = git('rev-parse', 'HEAD');
      const world = fakeWorld({ prs: [component(11, { headRefOid: head, headRefName: 'feat/original', isDraft: mode !== 'fast', statusCheckRollup: mode === 'fast' ? green() : [] })], queued: [11] });
      const createBranch = world.deps.gh.createBranch;
      world.deps.gh.createBranch = (branch, sha) => { git('branch', branch, sha); return createBranch(branch, sha); };
      const mergeInto = world.deps.gh.mergeInto;
      world.deps.gh.mergeInto = (branch, sha, message) => {
        git('switch', branch);
        git('merge', '--no-ff', sha, '-m', message);
        return mergeInto(branch, sha, message);
      };
      world.deps.gh.squashOnto = () => { throw new Error('original commit history must never be squashed'); };
      const mergePr = world.deps.gh.mergePr;
      world.deps.gh.mergePr = (number, options) => {
        assert.equal(options.method, 'merge');
        git('switch', 'main');
        git('merge', '--no-ff', world.pulls.get(number).headRefName, '-m', `chore(train): land #${number}`);
        return mergePr(number, options);
      };
      const revParse = world.deps.git.revParse;
      world.deps.git.revParse = (ref) => ref === 'origin/main' ? base : revParse(ref);
      if (mode === 'train') assert.equal(runConductor(world).state, 'drained');
      else assert.equal(runPrLand(['11'], world.io, () => world.deps), 0);
      const reachable = new Set(git('rev-list', 'main').split('\n'));
      for (const original of originals) {
        const sha = original.split('\0')[0];
        assert.ok(reachable.has(sha), `original commit ${sha} must remain reachable from main`);
        assert.equal(git('show', '-s', '--format=%H%x00%B%x00%an%x00%ae', sha), original);
      }
      assert.equal(originals.length, 10);
      assert.equal(Number(git('rev-list', '--count', '--merges', 'main')), mode === 'train' ? 2 : 1, 'fast PRs add one merge; trains also retain their integration merge');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
  }

  it('lands a green train behind one CI run, ejecting a conflicting component and continuing', () => {
    const world = fakeWorld({ prs: [component(11), component(12), component(13)], queued: [11, 12, 13], conflicts: new Set([12]) });
    const result = runConductor(world);

    assert.equal(result.state, 'drained');
    assert.deepEqual(result.landed, [11, 13]);
    assert.equal(called(world, 'openPr').length, 1, 'one CI run for the whole train');
    assert.match(called(world, 'openPr')[0][1].title, /^chore\(merge\): #11 #13$/);
    assert.match(called(world, 'openPr')[0][1].body, /- #11 `feat\/change-11@11ccccccc` feat: change 11/);

    const [merge] = called(world, 'mergePr');
    assert.equal(merge[2].sha, 'train-head-2001', 'the merge is pinned to the head CI measured');
    assert.equal(merge[2].method, 'merge', 'the train must preserve its original commit ancestry');
    assert.equal(called(world, 'squashOnto').length, 0, 'no component history may be rewritten');
    assert.deepEqual(called(world, 'mergeInto').map(([, , sha, message]) => [sha, message]), [
      [component(11).headRefOid, 'feat: change 11 (#11)'],
      [component(12).headRefOid, 'feat: change 12 (#12)'],
      [component(13).headRefOid, 'feat: change 13 (#13)'],
    ]);

    const ejected = world.pulls.get(12);
    assert.equal(ejected.state, 'OPEN');
    assert.deepEqual(ejected.labels, []);
    assert.ok(ejected.comments.at(-1).body.startsWith(EJECTED_MARKER));
    assert.match(ejected.comments.at(-1).body, /#11, which are ahead of it/);

    for (const number of [11, 13]) {
      const pr = world.pulls.get(number);
      assert.equal(pr.state, 'CLOSED');
      assert.ok(pr.comments.at(-1).body.startsWith(LANDED_MARKER));
      assert.match(pr.comments.at(-1).body, /train #2001/);
    }
    const deleted = called(world, 'deleteBranch').map(([, branch]) => branch);
    assert.ok(deleted.includes('feat/change-11') && deleted.includes('feat/change-13'));
    assert.ok(!deleted.includes('feat/change-12'), 'an ejected component keeps its branch');
    assert.equal(world.locks.has(LOCK_REF), false, 'the lock is released when the queue drains');
  });

  it('merges a green train only while holding the fast-path lock, then releases it', () => {
    const world = fakeWorld({ prs: [component(21)], queued: [21] });
    const merge = world.deps.gh.mergePr;
    const heldAtMerge = [];
    world.deps.gh.mergePr = (...args) => {
      heldAtMerge.push(world.locks.has(FAST_LOCK_REF));
      return merge(...args);
    };
    const result = runConductor(world);

    assert.deepEqual(result.landed, [21]);
    assert.deepEqual(heldAtMerge, [true], 'no fast-path merge can land between the drift check and this merge');
    assert.equal(world.locks.has(FAST_LOCK_REF), false);
  });

  it('waits for main to reach the squash commit before judging a component landed', () => {
    const world = fakeWorld({ prs: [component(31)], queued: [31] });
    const merge = world.deps.gh.mergePr;
    let squash = null;
    world.deps.gh.mergePr = (number, options) => {
      const result = merge(number, options);
      squash = `squash-${number}`;
      return { ...result, sha: squash };
    };
    // GitHub answers the merge before origin/main moves: two stale reads, then the squash.
    let reads = 0;
    const revParse = world.deps.git.revParse;
    world.deps.git.revParse = (ref) => {
      if (ref !== 'origin/main' || squash === null) return revParse(ref);
      reads += 1;
      return reads > 2 ? squash : revParse(ref);
    };
    const contained = world.deps.git.isContained;
    world.deps.git.isContained = (base, sha) => (reads > 2 ? contained(base, sha) : false);
    const result = runConductor(world);

    assert.deepEqual(result.landed, [31]);
    assert.equal(called(world, 'openPr').length, 1, 'one train, not a second one for a component that already landed');
    assert.equal(world.pulls.get(31).state, 'CLOSED');
  });

  it('keeps the branch of a component main holds only as a squashed copy', () => {
    const world = fakeWorld({ prs: [component(33)], queued: [33] });
    world.deps.git.isContained = () => true;
    world.deps.git.isAncestor = (ancestor, descendant) => !(descendant === 'origin/main' && ancestor === world.pulls.get(33).headRefOid);
    runConductor(world);

    const deleted = called(world, 'deleteBranch').map(([, branch]) => branch);
    assert.ok(!deleted.includes(world.pulls.get(33).headRefName), 'tree containment alone must not delete a branch');
    assert.match(world.pulls.get(33).comments.at(-1).body, /does not provably contain/);
  });

  it('never queues a component a merged train carried again, even when containment is unproven', () => {
    const world = fakeWorld({ prs: [component(32)], queued: [32] });
    world.deps.git.isContained = () => false;
    world.deps.git.isAncestor = () => false;
    runConductor(world);

    assert.equal(called(world, 'openPr').length, 1, 'a second train would land it twice');
    const pr = world.pulls.get(32);
    assert.deepEqual(pr.labels, []);
    assert.match(pr.comments.at(-1).body, /does not provably contain/);
  });

  it('bisects a red train and ejects only the breaker', () => {
    const breaker = 3;
    const world = fakeWorld({
      prs: [1, 2, 3, 4].map((n) => component(n)),
      queued: [1, 2, 3, 4],
      ci: (numbers) => (numbers.includes(breaker) ? red(['Unit · Contract']) : green()),
    });
    // Sequential, so the halves read in order; the speculative bisect is below.
    const result = runConductor(world, { speculate: false });
    assert.deepEqual(result.landed, [1, 2, 4]);
    const trains = called(world, 'openPr').map(([, { title }]) => title);
    assert.deepEqual(trains, [
      'chore(merge): #1 #2 #3 #4',
      'chore(merge): #1 #2',
      'chore(merge): #3 #4',
      'chore(merge): #3 — feat: change 3',
      'chore(merge): #4 — feat: change 4',
    ]);
    const note = world.pulls.get(3).comments.at(-1).body;
    assert.ok(note.startsWith(EJECTED_MARKER));
    assert.match(note, /Unit · Contract FAILURE https:\/\/github.com\/wlsdks\/ontology-atlas\/actions\/runs\/777/);
    assert.deepEqual(world.pulls.get(3).labels, []);
  });

  it('ejects a lone train red at a test or lint step without rerunning it', () => {
    for (const step of ['Run affected MCP boundary evidence', 'Lint Rust with clippy']) {
      const world = fakeWorld({ prs: [component(7)], queued: [7], ci: () => red(['MCP'], 993), runJobs: stoppedAt(step) });
      assert.deepEqual(runConductor(world).landed, [], step);
      assert.equal(called(world, 'rerunFailed').length, 0, `${step} judges the code; a rerun judges it again`);
      assert.ok(world.pulls.get(7).comments.at(-1).body.startsWith(EJECTED_MARKER));
      assert.match(world.out.join('\n'), new RegExp(`red without a rerun: it failed at ${step}, which judges the code`));
    }
  });

  it('reruns the failed jobs of a red train once when a setup step failed, or when the context is named --flaky', () => {
    const flakyCi = (numbers, reruns) => (reruns === 0 ? red(['Playwright (chromium 2/3)'], 991) : green());
    const flaky = fakeWorld({ prs: [component(7)], queued: [7], ci: flakyCi, runJobs: testFailed });
    assert.deepEqual(runConductor(flaky, { flaky: ['Playwright (chromium 2/3)'] }).landed, [7]);
    assert.deepEqual(called(flaky, 'rerunFailed').map(([, id]) => id), ['991']);
    assert.equal(called(flaky, 'openPr').length, 1, 'a rerun reuses the train, not a new CI run set');

    const setup = fakeWorld({ prs: [component(7), component(8)], queued: [7, 8], ci: (numbers, reruns) => (reruns === 0 ? red(['MCP'], 992) : green()), runJobs: setupFailed });
    assert.deepEqual(runConductor(setup, { speculate: false }).landed, [7, 8], 'a setup failure is not bisected');
    assert.equal(called(setup, 'rerunFailed').length, 1);
    assert.match(setup.out.join('\n'), /red on MCP before any step judged the code; rerunning only the failed jobs once/);

    const again = fakeWorld({ prs: [component(7)], queued: [7], ci: () => red(['MCP'], 992), runJobs: setupFailed });
    assert.deepEqual(runConductor(again).landed, []);
    assert.equal(called(again, 'rerunFailed').length, 1, 'one rerun, then the author gets it back');
    assert.ok(again.pulls.get(7).comments.at(-1).body.startsWith(EJECTED_MARKER));
  });

  it('settles a lone red train as red at once when GitHub refuses its rerun', () => {
    const world = fakeWorld({ prs: [component(8)], queued: [8], ci: () => red(['MCP'], 993), runJobs: setupFailed });
    let asked = 0;
    world.deps.gh.rerunFailed = () => { asked += 1; return false; };
    assert.deepEqual(runConductor(world).landed, []);
    assert.equal(asked, 1);
    assert.ok(world.out.some((line) => /train #\d+ is red and GitHub refused to rerun its failed jobs; settling it as red/.test(line)));
    assert.ok(world.pulls.get(8).comments.at(-1).body.startsWith(EJECTED_MARKER));
  });

  it('settles a train red within minutes when a required lane can never report, without a rerun', () => {
    // Train #3825's head, recorded: e2e.yml did not parse, so its Playwright contexts never appeared.
    const e2e = { id: 45021128174, name: '.github/workflows/e2e.yml', path: '.github/workflows/e2e.yml', status: 'completed', conclusion: 'failure', url: 'https://github.com/wlsdks/ontology-atlas/actions/runs/45021128174' };
    const checksRun = { id: 45021138677, name: 'Checks', path: '.github/workflows/checks.yml', status: 'completed', conclusion: 'success', url: 'https://github.com/wlsdks/ontology-atlas/actions/runs/45021138677' };
    const withoutPlaywright = () => green().filter((check) => !check.name.startsWith('Playwright'));
    const started = (world) => world.deps.now();

    const parse = fakeWorld({ prs: [component(3824)], queued: [3824], ci: withoutPlaywright, runs: () => [e2e, checksRun], jobs: (id) => (id === e2e.id ? 0 : 9) });
    const parseStart = started(parse);
    assert.deepEqual(runConductor(parse).landed, []);
    assert.ok(parse.deps.now() - parseStart < 5 * 60_000, 'red in minutes, not after the 90-minute timeout');
    assert.equal(called(parse, 'rerunFailed').length, 0, 'a file GitHub cannot parse is never rerun');
    const ejected = parse.pulls.get(3824).comments.at(-1).body;
    assert.ok(ejected.startsWith(EJECTED_MARKER));
    assert.match(ejected, /\.github\/workflows\/e2e\.yml failed before any job ran \(workflow file error\) https:\/\/github\.com\/wlsdks\/ontology-atlas\/actions\/runs\/45021128174/);

    const silent = fakeWorld({ prs: [component(3826)], queued: [3826], ci: withoutPlaywright, runs: () => [checksRun], jobs: () => 9 });
    const silentStart = started(silent);
    assert.deepEqual(runConductor(silent).landed, []);
    const waited = silent.deps.now() - silentStart;
    assert.ok(waited >= 3 * 60_000 && waited < 10 * 60_000, `the grace passed, then red: ${waited / 60_000} min`);
    assert.match(silent.pulls.get(3826).comments.at(-1).body, /Playwright \(chromium 1\/3\) never reported, though every workflow run for this head finished/);
  });

  it('rebuilds a train from the current heads when a component is pushed while it flies, without ejecting it', () => {
    const fixed = 'f1xed'.padEnd(40, '0');
    let world;
    world = fakeWorld({
      prs: [component(3824)],
      queued: [3824],
      ci: () => (world.pulls.get(3824).headRefOid === fixed ? green() : red(['MCP'], 3825)),
    });
    const readPr = world.deps.gh.readPr;
    world.deps.gh.readPr = (number) => {
      if (number === 2001) world.pulls.get(3824).headRefOid = fixed;
      return readPr(number);
    };
    assert.deepEqual(runConductor(world).landed, [3824]);
    assert.equal(called(world, 'openPr').length, 2, 'the train was rebuilt once');
    assert.equal(called(world, 'mergeInto').at(-1)[2], fixed, 'the rebuilt train carries the pushed head');
    assert.equal(called(world, 'rerunFailed').length, 0, 'the old head was not judged');
    assert.ok(world.out.includes(`#3824 moved from ${component(3824).headRefOid.slice(0, 9)} to f1xed0000 while train #2001 was in flight; rebuilding the train from the current heads`));
    assert.ok(!world.pulls.get(3824).comments.some((c) => c.body.startsWith(EJECTED_MARKER)));
  });

  it('rebuilds a green train when main moved into its files while CI ran', () => {
    const world = fakeWorld({
      prs: [component(5)],
      queued: [5],
      mainDrift: (trainIndex) => (trainIndex === 1 ? ['src/change-5.ts'] : ['src/unrelated.ts']),
    });
    const result = runConductor(world);
    assert.deepEqual(result.landed, [5]);
    assert.equal(called(world, 'openPr').length, 2, 'the drifted train was rebuilt once on the new main');
    assert.match(called(world, 'closePr')[0][2], /main moved into src\/change-5.ts/);
  });

  describe('when main moved by a change every lane reads while CI ran', () => {
    const mainAtCut = 'main'.padEnd(40, '0');
    const mainMoved = 'moved'.padEnd(40, '0');
    // `main` moves to another sha once the first train is open, so the delta has a real range.
    const lockfileUnderFirstTrain = () => {
      let world = null;
      world = fakeWorld({
        prs: [component(5)],
        queued: [5],
        mainDrift: (trainIndex) => (trainIndex === 1 ? ['pnpm-lock.yaml'] : []),
        mainHead: () => (world && called(world, 'openPr').length > 0 ? mainMoved : mainAtCut),
      });
      return world;
    };
    const mainDelta = (world, read) => {
      const { git } = world.deps;
      const statusOf = git.diffNameStatus;
      const ranges = [];
      git.diffNameStatus = (from, to) => {
        ranges.push([from, to]);
        return to === git.revParse('origin/main') ? read(git.diffNames(from, to)) : statusOf(from, to);
      };
      return ranges;
    };
    const asModified = (paths) => paths.map((path) => ({ status: 'M', path }));

    it('rebuilds a green train on today\'s main though main touched none of its files', () => {
      const world = lockfileUnderFirstTrain();
      const ranges = mainDelta(world, asModified);
      const result = runConductor(world);
      assert.deepEqual(ranges[0], [mainAtCut, mainMoved], 'the plan reads main\'s delta from the train base to main now');
      assert.deepEqual(result.landed, [5]);
      assert.equal(called(world, 'openPr').length, 2, 'the train was rebuilt once on the new main');
      assert.match(called(world, 'closePr')[0][2], /^Green, but main moved by a change every lane reads \(root dependency or package contract changed — exhaustive lanes\) while CI ran\./);
      assert.ok(world.out.some((line) => /main moved by a change every lane reads .* while CI ran; rebuilding train #2001 on today's main/.test(line)));
    });

    it('waits and checks again when main\'s change could not be read, never merging over it', () => {
      const world = lockfileUnderFirstTrain();
      let reads = 0;
      mainDelta(world, (paths) => ((reads += 1) === 1 ? null : paths.map((path) => ({ status: 'M', path }))));
      const result = runConductor(world);
      assert.ok(world.out.includes('could not plan the CI lanes of what main changed since the train base; checking again next poll'));
      assert.deepEqual(result.landed, [5]);
      assert.equal(called(world, 'openPr').length, 2, 'once read, the full-plan change still rebuilt the train');
    });

    it('names the full-plan move when it ejects a lone pull request rebuilt too often', () => {
      const world = fakeWorld({ prs: [component(5)], queued: [5], mainDrift: () => ['pnpm-lock.yaml'] });
      mainDelta(world, asModified);
      runConductor(world);
      const ejection = world.pulls.get(5).comments.at(-1).body;
      assert.ok(ejection.startsWith(EJECTED_MARKER));
      assert.match(ejection, /: main moved by a change every lane reads \(root dependency or package contract changed — exhaustive lanes\) while CI ran, 3 times in a row; rebuilding did not settle/);
    });
  });

  it('waits when main could not be fetched before a train merges, never trusting a stale origin/main', () => {
    const world = fakeWorld({ prs: [component(5)], queued: [5] });
    const fetch = world.deps.git.fetch;
    let failures = 0;
    world.deps.git.fetch = (refs) => {
      const settling = refs.length === 1 && refs[0] === 'main' && world.locks.has(FAST_LOCK_REF);
      if (settling && failures === 0) {
        failures += 1;
        return false;
      }
      return fetch(refs);
    };
    const result = runConductor(world);
    const waited = world.out.indexOf('could not fetch main before merging train #2001; checking again next poll');
    assert.ok(waited >= 0);
    assert.ok(world.out.findIndex((line) => /^train #2001 is green on/.test(line)) > waited, 'nothing merged on the stale main');
    assert.deepEqual(result.landed, [5]);
  });

  /*
   * ⚠️ The conductor renews its lease before every wait. A wait that skipped the refresh would
   * age the lock past its lease under a live conductor and invite the next lander to force-take
   * it: two conductors on one lock, the defect this file exists to prevent.
   */
  it('renews the lease before every wait it makes while holding the lock', () => {
    const world = fakeWorld({ prs: [component(1), component(2)], queued: [1, 2], ci: (numbers) => (numbers.length > 1 ? red(['MCP']) : green()) });
    runConductor(world);
    const holding = world.events.slice(world.events.indexOf(`take ${LOCK_REF}`), world.events.indexOf(`release ${LOCK_REF}`));
    const sleeps = holding.map((event, index) => [event, index]).filter(([event]) => event === 'sleep');
    assert.ok(sleeps.length > 3);
    for (const [, index] of sleeps) assert.equal(holding[index - 1], 'refresh', `a wait at event ${index} was not preceded by a refresh`);
  });

  it('takes out a queued pull request it must refuse, without stopping the train', () => {
    const world = fakeWorld({ prs: [component(8, { mergeable: 'CONFLICTING' }), component(9)], queued: [8, 9] });
    assert.deepEqual(runConductor(world).landed, [9]);
    assert.ok(world.pulls.get(8).comments.at(-1).body.startsWith(EJECTED_MARKER));
  });
});

/*
 * Two trains in flight. The second is cut from the first one's head while the first one's CI
 * runs, so both CI runs overlap; it lands only after the first one lands, and is closed, never
 * merged, when the first one does not.
 */
describe('a speculative second train', () => {
  const prs = () => [1, 2, 3, 4].map((n) => component(n));
  const titles = (world) => called(world, 'openPr').map(([, { title }]) => title);
  const index = (world, name, predicate = () => true) => world.calls.findIndex((call) => call[0] === name && predicate(call));

  it('lands A then B, one CI run each, with B\'s CI running while A\'s does', () => {
    const world = fakeWorld({ prs: prs(), queued: [1, 2, 3, 4] });
    const result = runConductor(world, { batch: 2 });

    assert.deepEqual(result.landed, [1, 2, 3, 4]);
    assert.deepEqual(titles(world), ['chore(merge): #1 #2', 'chore(merge): #3 #4'], 'two trains, one CI run each');
    assert.deepEqual(called(world, 'mergePr').map(([, number]) => number), [2001, 2002], 'merged in order: A, then B');
    const bOpened = index(world, 'openPr', ([, o]) => o.title.endsWith('#3 #4'));
    assert.ok(bOpened < index(world, 'mergePr'), 'B opened before A merged: the two CI runs overlapped');
    assert.ok(bOpened < index(world, 'readPr', ([, n]) => n === 2001), 'B opened before A was even polled');

    const [, bBranch, bBase] = called(world, 'createBranch')[1];
    assert.match(bBranch, /^train\/.*-3$/);
    assert.match(bBase, /^head:train\/.*-1$/, 'B is cut from A\'s head, not from main');
    assert.match(called(world, 'openPr')[1][1].body, /onto train #2001 .*speculatively/);
    assert.equal(called(world, 'closePr').filter(([, n]) => n >= 2001).length, 0, 'nothing discarded');

    // Both file sets were in the lock while both flew, so a fast path saw both.
    const both = called(world, 'refreshLock').map(([, , body]) => body).find((body) => body.trains?.length === 2 && body.trains.every((t) => t.pr));
    assert.ok(both, 'the lock recorded two trains in flight');
    assert.deepEqual(both.trains.map((t) => t.files), [['src/change-1.ts', 'src/change-2.ts'], ['src/change-3.ts', 'src/change-4.ts']]);
    assert.deepEqual(both.train.files, ['src/change-1.ts', 'src/change-2.ts', 'src/change-3.ts', 'src/change-4.ts']);
    assert.equal(both.pr, 2001);
  });

  it('discards B when A goes red, never merges it, and rebuilds it from main after the bisect', () => {
    const world = fakeWorld({ prs: prs(), queued: [1, 2, 3, 4], ci: (numbers) => (numbers.includes(1) ? red(['MCP']) : green()) });
    const result = runConductor(world, { batch: 2 });

    assert.deepEqual(result.landed, [2, 3, 4]);
    assert.deepEqual(titles(world), [
      'chore(merge): #1 #2',
      'chore(merge): #3 #4', // speculative on A: discarded
      'chore(merge): #1 — feat: change 1',
      'chore(merge): #2 — feat: change 2', // speculative on #1: discarded, its half put back
      'chore(merge): #2 — feat: change 2',
      'chore(merge): #3 #4', // speculative on #2, which lands: so does this
    ]);
    const merged = called(world, 'mergePr').map(([, n]) => n);
    assert.ok(!merged.includes(2002) && !merged.includes(2004), 'a discarded train is never merged');
    assert.deepEqual(merged, [2005, 2006]);
    const discard = world.pulls.get(2002).comments.at(-1).body;
    assert.match(discard, /^Discarded: it was cut on top of train #2001, which went red/);
    assert.ok(!discard.startsWith(RED_CLOSE_PREFIX), 'a discard is not counted as a red train');
    assert.ok(world.pulls.get(1).comments.at(-1).body.startsWith(EJECTED_MARKER));
    assert.equal(called(world, 'createBranch')[4][2], 'main'.padEnd(40, '0'), 'after the bisect, the rebuilt train is cut from main');
  });

  it('lands A and bisects B when B is red on top of a green A', () => {
    const world = fakeWorld({ prs: prs(), queued: [1, 2, 3, 4], ci: (numbers) => (numbers.includes(4) ? red(['Unit · Contract']) : green()) });
    const result = runConductor(world, { batch: 2 });

    assert.deepEqual(result.landed, [1, 2, 3]);
    assert.deepEqual(called(world, 'mergePr').map(([, n]) => n), [2001, 2003]);
    const bClose = world.pulls.get(2002).comments.at(-1).body;
    assert.ok(bClose.startsWith(RED_CLOSE_PREFIX), 'B is judged red on its own, after A landed');
    assert.match(bClose, /Split into #3 \| #4/);
    assert.deepEqual(titles(world).slice(2), ['chore(merge): #3 — feat: change 3', 'chore(merge): #4 — feat: change 4']);
    assert.ok(world.pulls.get(4).comments.at(-1).body.startsWith(EJECTED_MARKER));
    assert.equal(world.pulls.get(3).state, 'CLOSED');
  });

  it('bisects with speculation too: the second half rides on the first', () => {
    const world = fakeWorld({ prs: prs(), queued: [1, 2, 3, 4], ci: (numbers) => (numbers.includes(3) ? red(['Unit · Contract']) : green()) });
    assert.deepEqual(runConductor(world).landed, [1, 2, 4]);
    assert.equal(titles(world)[2], 'chore(merge): #3 #4');
    assert.match(called(world, 'openPr')[2][1].body, /onto train #2002/, 'the second half was cut on the first half');
  });

  it('closes the train still in flight before an error releases the lock', () => {
    // A lands; reading B then throws, as `gh pr view` does once the conductor's working
    // directory is removed. The released lock no longer records B, so only this conductor can close it.
    const running = REQUIRED_CONTEXTS.map((name) => ({ name, status: 'IN_PROGRESS', conclusion: '', startedAt: '2026-09-26T10:01:00Z' }));
    const world = fakeWorld({ prs: prs(), queued: [1, 2, 3, 4], ci: (numbers) => (numbers.includes(3) ? running : green()) });
    const readPr = world.deps.gh.readPr;
    world.deps.gh.readPr = (number) => {
      if (number === 2002 && world.pulls.get(2001).state === 'MERGED') {
        throw new Error('gh pr view 2002 failed: failed to run git: fatal: Unable to read current working directory: No such file or directory');
      }
      return readPr(number);
    };

    assert.throws(() => runConductor(world, { batch: 2 }), /Unable to read current working directory/);

    assert.equal(world.pulls.get(2001).state, 'MERGED');
    assert.equal(world.pulls.get(2002).state, 'CLOSED', 'the speculative train is not left open');
    const bBranch = called(world, 'createBranch')[1][1];
    assert.ok(called(world, 'deleteBranch').some(([, branch]) => branch === bBranch), 'its branch is deleted');
    const released = index(world, 'releaseLock', ([, ref]) => ref === LOCK_REF);
    assert.ok(index(world, 'closePr', ([, n]) => n === 2002) < released, 'closed before the lock is released');
    assert.equal(world.locks.has(LOCK_REF), false, 'the lock is released all the same');
    for (const n of [3, 4]) assert.deepEqual(world.pulls.get(n).labels.map((l) => l.name), [QUEUE_LABEL], `#${n} stays queued`);
  });

  it('deletes the branch of a train in flight even when closing it fails too', () => {
    // Without a working directory `gh pr close` fails like `gh pr view`; `gh api` still deletes the branch.
    const running = REQUIRED_CONTEXTS.map((name) => ({ name, status: 'IN_PROGRESS', conclusion: '', startedAt: '2026-09-26T10:01:00Z' }));
    const world = fakeWorld({ prs: prs(), queued: [1, 2, 3, 4], ci: (numbers) => (numbers.includes(3) ? running : green()) });
    const gone = () => world.pulls.get(2001).state === 'MERGED';
    const readPr = world.deps.gh.readPr;
    world.deps.gh.readPr = (number) => {
      if (number === 2002 && gone()) throw new Error('gh pr view 2002 failed: Unable to read current working directory');
      return readPr(number);
    };
    const closePr = world.deps.gh.closePr;
    world.deps.gh.closePr = (number, body) => {
      if (number === 2002 && gone()) throw new Error('gh pr close 2002 failed: Unable to read current working directory');
      return closePr(number, body);
    };

    assert.throws(() => runConductor(world, { batch: 2 }), /Unable to read current working directory/);

    const bBranch = called(world, 'createBranch')[1][1];
    assert.ok(called(world, 'deleteBranch').some(([, branch]) => branch === bBranch), 'its branch is deleted');
    assert.equal(world.locks.has(LOCK_REF), false, 'the lock is released all the same');
  });

  it('keeps one train in flight with --no-speculate', () => {
    const world = fakeWorld({ prs: prs(), queued: [1, 2, 3, 4] });
    runConductor(world, { batch: 2, speculate: false });
    assert.ok(index(world, 'mergePr') < index(world, 'openPr', ([, o]) => o.title.endsWith('#3 #4')));
  });

  it('records the head train with the union of files for a reader that knows only `train`', () => {
    assert.deepEqual(lockTrains([]), { train: null, trains: [] });
    const both = lockTrains([{ pr: 1, files: ['b'] }, { pr: 2, files: ['a', 'b'] }]);
    assert.deepEqual(both.train, { pr: 1, files: ['a', 'b'] });
    assert.equal(lockTrains([{ pr: 1, files: ['b'] }, { pr: null, files: null }]).train.files, null, 'assembling: unknown, never partial');
  });
});

describe('the train size a conductor chooses', () => {
  const trainPr = (number, size, red) => ({
    number,
    title: `chore(train): land ${Array.from({ length: size }, (_, i) => `#${number * 100 + i}`).join(' ')}`,
    state: red ? 'CLOSED' : 'MERGED',
    headRefName: `train/20260926T100000Z-${number}`,
    comments: red ? [{ body: `${RED_CLOSE_PREFIX}MCP FAILURE. Split into halves.` }] : [],
  });
  const land = (world, argv) => runPrLand(argv, world.io, () => world.deps);

  it('measures it from recent trains when --batch is absent, and prints why', () => {
    // 12 of 20 ten-PR trains green: p is about 5 %, so a train of 13.
    const history = Array.from({ length: 20 }, (_, i) => trainPr(i + 1, 10, i >= 12));
    const world = fakeWorld({ prs: Array.from({ length: 16 }, (_, i) => component(i + 1)), queued: Array.from({ length: 16 }, (_, i) => i + 1), history });
    assert.equal(land(world, ['--conduct']), 0);
    assert.ok(world.out.some((line) => /train size 13: 20 recent train\(s\), 8 red; about 5\.0 %/.test(line)));
    assert.equal(called(world, 'openPr')[0][1].title.match(/#\d+/g).length, 13);
  });

  it('lets --batch override the measurement', () => {
    const world = fakeWorld({ prs: [component(1), component(2)], queued: [1, 2], history: [] });
    assert.equal(land(world, ['--conduct', '--batch=1']), 0);
    assert.ok(world.out.some((line) => line === 'train size 1 (--batch)'));
  });

  it('keeps the default when the history is short or unreadable', () => {
    const world = fakeWorld({ prs: [component(1)], queued: [1], history: [trainPr(1, 1, true)] });
    land(world, ['--conduct']);
    assert.ok(world.out.some((line) => /train size 20: 1 recent train\(s\), 1 red; fewer than 8/.test(line)));
    const unreadable = fakeWorld({ prs: [component(1)], queued: [1], history: null });
    land(unreadable, ['--conduct']);
    assert.ok(unreadable.out.some((line) => /train size 20: recent trains could not be read/.test(line)));
  });
});

describe('pnpm pr:land <n>, end to end against the fake', () => {
  const land = (world, argv) => runPrLand(argv, world.io, () => world.deps);

  it('queues a draft main moved into once its own CI is green, conducts, and exits 0 once it landed', () => {
    const world = fakeWorld({ prs: [component(21)], mainMoves: () => ['src/change-21.ts'] });
    assert.equal(land(world, ['21']), 0);
    assert.ok(world.out.some((line) => /FAIL ready-green/.test(line)), 'the fast-path verdict is printed rule by rule');
    const order = world.calls.map(([name]) => name).filter((name) => ['markReady', 'addLabel', 'openPr'].includes(name));
    assert.deepEqual(order, ['markReady', 'addLabel', 'openPr'], 'its own CI came before the label, and the label before the train');
    assert.ok(world.out.some((line) => /PR #21 landed through a train/.test(line)));
    assert.equal(called(world, 'addLabel').length, 1);
    assert.equal(world.pulls.get(21).state, 'CLOSED');
  });

  it('marks a disjoint draft ready, waits for its own CI and merges it without a train', () => {
    const world = fakeWorld({ prs: [component(26)] });
    assert.equal(land(world, ['26']), 0);
    assert.equal(called(world, 'markReady').length, 1);
    const [merge] = called(world, 'mergePr');
    assert.equal(merge[1], 26);
    assert.equal(merge[2].sha, component(26).headRefOid, 'it merges the head its own CI measured');
    assert.equal(merge[2].method, 'merge');
    assert.equal(called(world, 'openPr').length, 0, 'no train ran');
    assert.equal(called(world, 'addLabel').length, 0, 'it never joined the queue');
    assert.equal(world.locks.has(LOCK_REF), false);
    assert.ok(world.out.some((line) => /PR #26 merged on the fast path/.test(line)));
  });

  it('clears the branch it landed, directly or through a train, and none that is still open', () => {
    const cleared = (extra, options = {}) => {
      const world = fakeWorld({ prs: [component(28, extra)], ...options });
      land(world, ['28', ...(options.argv ?? [])]);
      return called(world, 'clearLanded').map(([, branch]) => branch);
    };
    assert.deepEqual(cleared({}), [component(28).headRefName]);
    assert.deepEqual(cleared({}, { mainMoves: () => ['src/change-28.ts'] }), [component(28).headRefName]);
    assert.deepEqual(cleared({ state: 'MERGED' }), [component(28).headRefName]);
    assert.deepEqual(cleared({}, { mainMoves: () => ['src/change-28.ts'], argv: ['--no-wait'] }), []);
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
      return () => [{ id: 7, name: 'Windows x64 Beta Check', path: '.github/workflows/windows-beta-check.yml', status: left-- > 0 ? 'queued' : 'completed', conclusion: null }];
    };
    const readsBeforeMerge = (world) => world.calls.slice(0, world.calls.findIndex(([name]) => name === 'mergePr')).filter(([name]) => name === 'listWorkflowRuns').length;

    it('holds a train that reads green', () => {
      const world = fakeWorld({ prs: [component(41)], queued: [41], runs: queuedFor(4) });
      assert.equal(land(world, ['--conduct']), 0);
      assert.ok(readsBeforeMerge(world) > 4, 'it merged while the run was queued');
    });

    it('holds a direct merge that reads green', () => {
      const world = fakeWorld({ prs: [component(42)], ownRuns: queuedFor(4) });
      assert.equal(land(world, ['42']), 0);
      assert.ok(readsBeforeMerge(world) > 4, 'it merged while the run was queued');
    });

    it('waits for no run once --allow-failing names the lane', () => {
      const world = fakeWorld({ prs: [component(43)], queued: [43], runs: queuedFor(Number.POSITIVE_INFINITY) });
      assert.equal(land(world, ['--conduct', '--allow-failing=Test Rust on Windows']), 0);
      assert.equal(called(world, 'mergePr').length, 1);
    });
  });

  it('hands back an own run red at a test step without rerunning it', () => {
    const world = fakeWorld({ prs: [component(31)], ownCi: () => red(['MCP'], 4343), runJobs: testFailed });
    assert.equal(land(world, ['31']), 1);
    assert.equal(called(world, 'rerunFailed').length, 0);
    assert.match(world.out.join('\n'), /was not rerun \(it failed at Run affected MCP boundary evidence, which judges the code; a rerun of the same commit judges it again\)/);
  });

  it('hands a red own run back to its author, unqueued and without a train', () => {
    const world = fakeWorld({ prs: [component(28)], ownCi: () => red(['MCP'], 4242), runJobs: setupFailed });
    assert.equal(land(world, ['28']), 1);
    assert.equal(called(world, 'mergePr').length, 0);
    assert.equal(called(world, 'addLabel').length, 0);
    assert.equal(called(world, 'openPr').length, 0);
    const text = world.out.join('\n');
    assert.match(text, /ERROR PR #28 is red on its own CI, again after one rerun of the failed jobs; nothing was queued/);
    assert.match(text, /ERROR {3}MCP FAILURE https:\/\/github.com\/wlsdks\/ontology-atlas\/actions\/runs\/4242/);
  });

  it('hands back a ready pull request already red after its rerun, without waiting', () => {
    const world = fakeWorld({ prs: [component(29, { isDraft: false, statusCheckRollup: red(['Unit · Contract']) })] });
    world.deps.gh.readRunAttempt = () => 2;
    assert.equal(land(world, ['29']), 1);
    assert.equal(world.events.filter((e) => e === 'sleep').length, 0);
    assert.equal(called(world, 'addLabel').length, 0);
  });

  it('hands back a draft main moved into when its own CI is red, and cuts no train with it', () => {
    const world = fakeWorld({ prs: [component(28)], ownCi: () => red(['MCP'], 4242), runJobs: testFailed, mainMoves: () => ['src/change-28.ts'] });
    assert.equal(land(world, ['28']), 1);
    assert.deepEqual([called(world, 'addLabel').length, called(world, 'openPr').length], [0, 0]);
    assert.ok(world.out.some((line) => /ERROR PR #28 is red on its own CI/.test(line)));
  });

  it('hands back an own run still red on a --flaky context after its one rerun', () => {
    const flaky = 'Playwright (chromium 1/3)';
    const world = fakeWorld({ prs: [component(30)], ownCi: () => red([flaky]) });
    assert.equal(land(world, ['30', `--flaky=${flaky}`]), 1);
    assert.equal(called(world, 'rerunFailed').length, 1);
    assert.deepEqual([called(world, 'addLabel').length, called(world, 'openPr').length], [0, 0]);
  });

  it('checks main again under the fast lock and takes the train when it moved in between', () => {
    let moved = false;
    const world = fakeWorld({ prs: [component(36)], mainMoves: () => (moved ? ['src/change-36.ts'] : []) });
    const takeLock = world.deps.gh.takeLock;
    world.deps.gh.takeLock = (ref, ...rest) => {
      if (ref === FAST_LOCK_REF) moved = true;
      return takeLock(ref, ...rest);
    };
    assert.equal(land(world, ['36']), 0);
    assert.ok(world.out.some((line) => /now FAIL disjoint-from-main: main also changed src\/change-36.ts/.test(line)));
    assert.notEqual(called(world, 'mergePr')[0][1], 36, 'the train merged, not the pull request directly');
  });

  it('merges a green head behind main directly when the tests reaching both sides pass on the trial merge', () => {
    const world = fakeWorld({
      prs: [component(37, { isDraft: false, statusCheckRollup: green() })],
      mainMoves: () => ['src/elsewhere.ts'],
      sharedTests: () => ({ state: 'passed', count: 1, command: 'pnpm exec vitest run src/both.test.ts', detail: 'every command exited 0' }),
    });
    assert.equal(land(world, ['37']), 0);
    const [run] = called(world, 'sharedTests');
    assert.deepEqual([run[1].head, run[1].prFiles, run[1].mainFiles], [component(37).headRefOid, ['src/change-37.ts'], ['src/elsewhere.ts']]);
    assert.equal(typeof run[1].onExit, 'function', 'a signal mid-run still removes the trial worktree');
    assert.equal(called(world, 'sharedTests').length, 1, 'the check under the fast lock reuses the proof for the same main');
    assert.ok(world.out.some((line) => /pass shared-tests-pass: all contract tests and 1 test file\(s\) reaching both sides pass on the trial merge: pnpm exec vitest run src\/both\.test\.ts/.test(line)));
    assert.equal(called(world, 'mergePr')[0][1], 37);
    assert.equal(called(world, 'mergePr')[0][2].sha, component(37).headRefOid);
    assert.equal(called(world, 'openPr').length, 0, 'no train ran');
  });

  it('merges a head behind main directly on the contracts alone when no other test reaches both sides', () => {
    const world = fakeWorld({ prs: [component(38, { isDraft: false, statusCheckRollup: green() })], mainMoves: () => ['docs/other.md'] });
    assert.equal(land(world, ['38']), 0);
    assert.ok(world.out.some((line) => /pass shared-tests-pass: all contract tests pass on the trial merge: pnpm exec vitest run tests\/contract/.test(line)));
    assert.equal(called(world, 'mergePr')[0][1], 38);
  });

  it('takes the train when a test reaching both sides fails on the trial merge', () => {
    const world = fakeWorld({
      prs: [component(39, { isDraft: false, statusCheckRollup: green() })],
      mainMoves: () => ['src/elsewhere.ts'],
      sharedTests: () => ({ state: 'failed', count: 1, command: 'node --test scripts/both.test.mjs', detail: 'node --test scripts/both.test.mjs: exit 1' }),
    });
    assert.equal(land(world, ['39']), 0);
    assert.ok(world.out.some((line) => /FAIL shared-tests-pass: all contract tests and 1 test file\(s\) reaching both sides fail on the trial merge/.test(line)));
    assert.ok(called(world, 'mergePr').every(([, number]) => number !== 39), 'the train merged it, on the tree that lands');
    assert.ok(world.out.some((line) => /PR #39 landed through a train/.test(line)));
  });

  it('takes the train without running tests when main changed one of its files', () => {
    const world = fakeWorld({ prs: [component(41, { isDraft: false, statusCheckRollup: green() })], mainMoves: () => ['src/change-41.ts'] });
    assert.equal(land(world, ['41']), 0);
    assert.equal(called(world, 'sharedTests').length, 0);
    assert.ok(world.out.some((line) => /FAIL disjoint-from-main/.test(line)));
    assert.ok(called(world, 'mergePr').every(([, number]) => number !== 41));
  });

  it('runs no shared tests while its own CI is unfinished, then runs them once it is green', () => {
    const world = fakeWorld({ prs: [component(42)], mainMoves: () => ['src/elsewhere.ts'] });
    assert.equal(land(world, ['42']), 0);
    assert.equal(called(world, 'markReady').length, 1, 'a draft behind main still runs its own CI first');
    assert.equal(called(world, 'sharedTests').length, 1);
    assert.equal(called(world, 'mergePr')[0][1], 42);
  });

  it('checks again when main moves between the check and the merge, then merges on the new main', () => {
    let head = 'main'.padEnd(40, '1');
    let fastLocks = 0;
    const world = fakeWorld({
      prs: [component(44, { isDraft: false, statusCheckRollup: green() })],
      mainHead: () => head,
      mainMoves: () => ['src/elsewhere.ts'],
      sharedTests: ({ main }) => ({ state: 'passed', count: 1, command: `vitest on ${main.slice(0, 5)}`, detail: 'ok' }),
    });
    const takeLock = world.deps.gh.takeLock;
    world.deps.gh.takeLock = (ref, ...rest) => {
      if (ref === FAST_LOCK_REF && (fastLocks += 1) === 1) head = 'main'.padEnd(40, '2');
      return takeLock(ref, ...rest);
    };
    assert.equal(land(world, ['44']), 0);
    assert.ok(world.out.some((line) => /main moved to main22222 before the merge; checking again on it \(recheck 1 of 3\)/.test(line)));
    const runs = called(world, 'sharedTests').map(([, input]) => input.main.slice(0, 5));
    assert.deepEqual(runs, ['main1', 'main2'], 'one run per main, the second outside the lock');
    assert.equal(fastLocks, 2);
    assert.equal(called(world, 'mergePr')[0][1], 44);
    assert.equal(called(world, 'openPr').length, 0, 'it did not fall back to a train');
  });

  it('takes the train when main keeps moving through every recheck', () => {
    let moves = 0;
    const world = fakeWorld({
      prs: [component(45, { isDraft: false, statusCheckRollup: green() })],
      mainHead: () => `main${moves}`.padEnd(40, '0'),
      mainMoves: () => ['src/elsewhere.ts'],
    });
    const takeLock = world.deps.gh.takeLock;
    world.deps.gh.takeLock = (ref, ...rest) => {
      if (ref === FAST_LOCK_REF) moves += 1;
      return takeLock(ref, ...rest);
    };
    assert.equal(land(world, ['45']), 0);
    assert.ok(world.out.some((line) => /main moved again after 3 rechecks; taking the train/.test(line)));
    assert.ok(called(world, 'mergePr').every(([, number]) => number !== 45));
  });

  it('leaves a pull request already queued to the train instead of running its own CI', () => {
    const world = fakeWorld({ prs: [component(43)], queued: [43], mainMoves: () => ['src/change-43.ts'] });
    assert.equal(land(world, ['43']), 0);
    assert.ok(world.out.some((line) => /taking the train: it is already queued for one/.test(line)));
    assert.equal(called(world, 'markReady').length, 0);
    assert.ok(world.out.some((line) => /PR #43 landed through a train/.test(line)));
  });

  it('conducts a queue nobody conducts instead of leaving it behind a direct merge', () => {
    const world = fakeWorld({ prs: [component(41), component(42)] });
    assert.equal(land(world, ['41', '--no-wait']), 0);
    assert.equal(land(world, ['42']), 0);
    assert.ok(world.out.some((line) => /PR #42's own CI is under way; it joins a train once that is green/.test(line)));
    assert.equal(world.pulls.get(41).state, 'CLOSED', '#41 landed through the train #42 conducted');
    assert.equal(world.pulls.get(41).labels.length, 0);

    const green42 = fakeWorld({ prs: [component(41), component(42, { isDraft: false, statusCheckRollup: green() })] });
    assert.equal(land(green42, ['41', '--no-wait']), 0);
    assert.equal(land(green42, ['42']), 0);
    assert.equal(called(green42, 'mergePr')[0][1], 42, '#42 merged directly');
    assert.ok(green42.out.some((line) => /conducting them before leaving/.test(line)));
    assert.equal(green42.pulls.get(41).state, 'CLOSED', 'and #41 did not stay queued with nobody conducting');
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
      assert.ok(world.out.some((line) => /ERROR PR #71 is red on its own CI, again after one rerun of the failed jobs; nothing was queued/.test(line)));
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
      assert.match(text, /ERROR PR #74 is red on its own CI and was not rerun \(GitHub refused to rerun run 505\); nothing was queued/);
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

    it('hands a red pull request back with --no-wait instead of queueing it', () => {
      const world = fakeWorld({ prs: [component(79, { isDraft: false, statusCheckRollup: red(['MCP']) })] });
      assert.equal(land(world, ['79', '--no-wait']), 1);
      assert.equal(called(world, 'addLabel').length, 0);
      assert.equal(called(world, 'rerunFailed').length, 0);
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

  it('reports a direct merge even when the queue behind it cannot be read', () => {
    const world = fakeWorld({ prs: [component(80, { isDraft: false, statusCheckRollup: green() })] });
    world.deps.gh.listQueue = () => { throw new Error('gh api graphql failed: rate limit exceeded'); };
    assert.equal(land(world, ['80']), 0);
    const merged = world.out.findIndex((line) => /PR #80 is merged/.test(line));
    const warned = world.out.findIndex((line) => /ERROR warning: PR #80 is merged, but the queue behind it could not be conducted \(.*rate limit exceeded\)/.test(line));
    assert.ok(merged >= 0 && warned > merged, 'the merge is reported first, the queue failure only warns');
  });

  describe('waiting for its own CI', () => {
    const running = () => REQUIRED_CONTEXTS.map((name) => ({ name, status: 'IN_PROGRESS', conclusion: '', startedAt: '2026-09-26T10:01:00Z' }));
    const sleeps = (world) => world.events.filter((e) => e === 'sleep').length;

    it('stops, unqueued, when GitHub refuses to mark the draft ready', () => {
      const world = fakeWorld({ prs: [component(60)] });
      world.deps.gh.markReady = () => false;
      assert.equal(land(world, ['60']), 1);
      assert.ok(world.out.some((line) => /ERROR PR #60 stopped waiting for its own CI: GitHub refused to mark it ready/.test(line)));
      assert.equal(sleeps(world), 0);
      assert.equal(called(world, 'addLabel').length, 0);
    });

    it('stops at once, unqueued, when the pull request is closed meanwhile', () => {
      const world = fakeWorld({ prs: [component(61)], onOwnCiRead: (pr) => { pr.state = 'CLOSED'; } });
      assert.equal(land(world, ['61']), 1);
      assert.ok(world.out.some((line) => /ERROR PR #61 stopped waiting for its own CI: it is closed now; nothing was queued/.test(line)));
      assert.equal(sleeps(world), 1);
      assert.equal(called(world, 'addLabel').length, 0, 'a stopped wait never falls through to the queue');
    });

    it('stops when the pull request is turned back into a draft, and merges nothing', () => {
      const world = fakeWorld({ prs: [component(62)], onOwnCiRead: (pr) => { pr.isDraft = true; } });
      assert.equal(land(world, ['62']), 1);
      assert.ok(world.out.some((line) => /it was turned back into a draft while its CI ran/.test(line)));
      assert.equal(called(world, 'mergePr').length, 0);
    });

    it('asks GitHub again only once when no run ever reports', () => {
      const world = fakeWorld({ prs: [component(63)], ownCi: () => [] });
      assert.equal(land(world, ['63', '--timeout-minutes=10']), 1);
      assert.equal(called(world, 'markDraft').length, 1);
      assert.ok(world.out.some((line) => /gave no verdict within 10 minutes/.test(line)));
    });

    it('gives up at the deadline without merging', () => {
      const world = fakeWorld({ prs: [component(64)], ownCi: running });
      assert.equal(land(world, ['64', '--timeout-minutes=2']), 1);
      assert.ok(world.out.some((line) => /ERROR PR #64 stopped waiting for its own CI: its CI gave no verdict within 2 minutes/.test(line)));
      assert.equal(called(world, 'mergePr').length, 0);
      assert.equal(called(world, 'addLabel').length, 0);
    });

    it('follows a push made while it waits and merges the new head', () => {
      const moved = 'f'.repeat(40);
      const world = fakeWorld({ prs: [component(65)], onOwnCiRead: (pr, reads) => { if (reads === 1) pr.headRefOid = moved; } });
      assert.equal(land(world, ['65']), 0);
      assert.ok(world.out.some((line) => /PR #65's head moved to fffffffff; waiting for that push's CI/.test(line)));
      assert.equal(called(world, 'mergePr')[0][2].sha, moved);
    });
  });

  it('takes the train when main moves into its files while its own CI runs', () => {
    let ready = false;
    const world = fakeWorld({ prs: [component(34)], mainMoves: () => (ready ? ['src/change-34.ts'] : []) });
    const markReady = world.deps.gh.markReady;
    world.deps.gh.markReady = (number) => {
      ready = true;
      return markReady(number);
    };
    assert.equal(land(world, ['34']), 0);
    assert.ok(world.out.some((line) => /FAIL disjoint-from-main: main also changed src\/change-34.ts/.test(line)));
    assert.ok(world.out.some((line) => /own CI is green, but it cannot merge directly; the train runs it on today's main/.test(line)));
    assert.equal(called(world, 'mergePr').length, 1, 'only the train merged');
    assert.notEqual(called(world, 'mergePr')[0][1], 34);
  });

  it('merges a green, disjoint pull request on the fast path without queueing it', () => {
    const world = fakeWorld({ prs: [component(22, { isDraft: false, statusCheckRollup: green() })] });
    assert.equal(land(world, ['22']), 0);
    const [merge] = called(world, 'mergePr');
    assert.equal(merge[1], 22);
    assert.equal(merge[2].sha, component(22).headRefOid);
    assert.equal(merge[2].title, 'feat: change 22 (#22)');
    assert.equal(merge[2].method, 'merge', 'the fast path must preserve original commits');
    assert.equal(called(world, 'addLabel').length, 0);
    assert.deepEqual(world.events.filter((e) => e.includes(FAST_LOCK_REF)), [`take ${FAST_LOCK_REF}`, `release ${FAST_LOCK_REF}`]);
    assert.equal(world.locks.has(LOCK_REF), false, 'the fast path never touched the train lock');
  });

  it('merges a ready, green full-plan pull request containing main directly while no train is in flight', () => {
    const world = fakeWorld({ prs: [component(28, { isDraft: false, statusCheckRollup: green(), files: ['pnpm-lock.yaml'] })] });
    assert.equal(land(world, ['28']), 0);
    assert.ok(world.out.some((line) => /pass not-full-plan: CI plans the full lanes \(.+\), and its own run covers the tree that lands/.test(line)));
    assert.equal(called(world, 'mergePr')[0][1], 28);
    assert.equal(called(world, 'openPr').length, 0, 'no train ran the full lanes again');
    assert.equal(called(world, 'addLabel').length, 0);
  });

  it('merges a full-plan draft directly on its own run', () => {
    const world = fakeWorld({ prs: [component(29, { files: ['pnpm-lock.yaml'] })] });
    assert.equal(land(world, ['29']), 0);
    assert.ok(world.out.some((line) => /FAIL not-full-plan: .*, and it is a draft, which runs nothing until it is marked ready$/.test(line)));
    assert.equal(called(world, 'mergePr')[0][1], 29);
    assert.equal(called(world, 'openPr').length, 0, 'one run, its own');
  });

  it('waits for a ready full-plan run before `Required checks` exists, then merges it directly', () => {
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
    assert.equal(called(world, 'openPr').length, 0, 'no train ran the full lanes again');
    assert.equal(called(world, 'addLabel').length, 0);
  });

  it('takes the train when a train in flight shares its files, and --no-wait leaves right after', () => {
    const trainLock = {
      pr: 1990, token: 'otherhost-1-1', holder: 'ada', host: 'otherhost', acquiredAt: '2026-09-26T09:59:00Z',
      leaseMinutes: LEASE_MINUTES, train: { pr: 1990, components: [5], files: ['src/change-23.ts'] },
    };
    const world = fakeWorld({ prs: [component(23, { isDraft: false, statusCheckRollup: green() })], lock: trainLock });
    assert.equal(land(world, ['23', '--no-wait']), 0);
    assert.ok(world.out.some((line) => /FAIL no-overlapping-train: the train in flight also changes src\/change-23.ts/.test(line)));
    assert.equal(called(world, 'mergePr').length, 0);
    assert.equal(called(world, 'addLabel').length, 1);
    assert.ok(world.out.some((line) => /landing now: train #1990/.test(line)));
  });

  it('says who must conduct when --no-wait finds nobody conducting', () => {
    const world = fakeWorld({ prs: [component(24)] });
    assert.equal(land(world, ['24', '--no-wait']), 0);
    assert.ok(world.out.some((line) => /pnpm pr:land --conduct/.test(line)));
    assert.equal(called(world, 'openPr').length, 0);
    const order = world.calls.map(([name]) => name).filter((name) => ['markReady', 'addLabel'].includes(name));
    assert.deepEqual(order, ['markReady', 'addLabel'], 'it starts its own CI, then queues and leaves');
    assert.equal(world.events.filter((event) => event === 'sleep').length, 1, 'it did not wait for the verdict');
  });

  it('exits 1 when its pull request is ejected', () => {
    const world = fakeWorld({ prs: [component(25)], conflicts: new Set([25]) });
    assert.equal(land(world, ['25', '--no-fast']), 1);
    assert.ok(world.out.some((line) => /ERROR PR #25 was taken out of the queue/.test(line)));
  });

  it('plans without writing anything to GitHub', () => {
    const world = fakeWorld({
      prs: [component(31), component(32, { isDraft: false, statusCheckRollup: green() }), component(33), component(35, { files: ['src/moved.ts'], isDraft: false, statusCheckRollup: green() })],
      queued: [33],
      conflicts: new Set([35]),
      mainConflicts: new Set([35]),
      behindMain: (sha) => sha === component(35).headRefOid,
      readOnly: true,
    });
    assert.equal(land(world, ['--plan', '31', '32', '35']), 0);
    const text = world.out.join('\n');
    assert.match(text, /PR #31: fast path not eligible/);
    assert.match(text, /PR #31: would mark it ready and wait for its own CI, then merge directly if it qualifies, and otherwise be queued/);
    assert.match(text, /PR #32: would merge now/);
    assert.match(text, /PR #35: would be queued/);
    assert.match(text, /next train \(2 of 2 queued\): chore\(merge\): #33 #35/);
    assert.match(text, /#35 feat\/change-35@35ccccccc: would conflict and be ejected/);
    assert.match(text, /\| feat: change 33 \(#33\)  \(Author 33\)/, 'the plan shows the commit main would get for each pull request');
    assert.match(text, /dry run: nothing was written to GitHub/);
    assert.deepEqual(world.calls.filter(([name]) => !['readPr', 'listWorkflowRuns'].includes(name)), [], 'plan made a write call');
  });

  it('plans no train for a queued pull request whose own CI did not pass, and says why', () => {
    const world = fakeWorld({ prs: [component(36), component(37), component(38)], queued: [36, 37], unjudged: [37], readOnly: true });
    assert.equal(land(world, ['--plan', '38']), 0);
    const text = world.out.join('\n');
    assert.match(text, /#37 is queued, but its own CI is not run, so no train takes it/);
    assert.match(text, /next train \(1 of 1 queued\): chore\(merge\): #36 /);
  });

  it('plans the shared-tests run for a green head behind main without running it', () => {
    const world = fakeWorld({ prs: [component(34, { isDraft: false, statusCheckRollup: green() })], mainMoves: () => ['src/elsewhere.ts'], readOnly: true });
    assert.equal(land(world, ['--plan', '34']), 0);
    assert.match(world.out.join('\n'), /PR #34: would run every contract and the tests it shares with main on the trial merge, then merge directly if they pass/);
    assert.equal(called(world, 'sharedTests').length, 0);
  });

  it('plans the speculative train that would ride on the next one', () => {
    const world = fakeWorld({ prs: [component(51), component(52), component(53)], queued: [51, 52, 53], conflicts: new Set([53]), readOnly: true });
    assert.equal(land(world, ['--plan', '51', '--batch=1']), 0);
    const text = world.out.join('\n');
    assert.match(text, /train size 1 \(--batch\)/);
    assert.match(text, /next train \(1 of 3 queued\): chore\(merge\): #51 /);
    assert.match(text, /speculative train while its CI runs \(1\): chore\(merge\): #52 /);
    assert.match(text, /lands only if that train lands, discarded if it does not/);
    assert.match(text, /#52 feat\/change-52@52ccccccc: merges cleanly/);
    assert.deepEqual(world.calls.filter(([name]) => !['readPr', 'listWorkflowRuns'].includes(name)), [], 'plan made a write call');

    // With a train in flight, its riders are not planned again and the next train rides on it.
    const trainLock = {
      pr: 1990, token: 'otherhost-1-1', holder: 'ada', host: 'otherhost', acquiredAt: '2026-09-26T09:59:00Z',
      leaseMinutes: LEASE_MINUTES, train: { pr: 1990, components: [51], files: ['src/change-51.ts'] }, trains: [{ pr: 1990, components: [51], files: ['src/change-51.ts'] }],
    };
    const flying = fakeWorld({ prs: [component(51), component(52)], queued: [51, 52], lock: trainLock, readOnly: true });
    land(flying, ['--plan', '52', '--no-fast']);
    const flyingText = flying.out.join('\n');
    assert.match(flyingText, /1 train\(s\) in flight carrying #51; the trains below form after it, the first one speculating on it/);
    assert.match(flyingText, /next train \(1 of 1 queued\): chore\(merge\): #52 — feat: change 52\n.*from train #1990's head/);

    const sequential = fakeWorld({ prs: [component(51), component(52)], queued: [51, 52], readOnly: true });
    land(sequential, ['--plan', '51', '--batch=1', '--no-speculate']);
    assert.match(sequential.out.join('\n'), /no speculative train: --no-speculate/);
  });

  it('prints the queue, the train in flight and its CI', () => {
    const world = fakeWorld({ prs: [component(41), component(42)], queued: [41, 42] });
    assert.equal(land(world, ['--queue']), 0);
    const text = world.out.join('\n');
    assert.match(text, /landing now: nothing is landing/);
    assert.match(text, /1\. #41 queued 0 min/);
    assert.match(text, /pnpm pr:land --conduct/);
  });
});

describe('GitHub merge transport preserves history', () => {
  it('uses a SHA-pinned merge commit by default and refuses squash or rebase', () => {
    const calls = [];
    const github = createGithub('owner/repo', (args) => { calls.push(args); return JSON.stringify({ merged: true, sha: 'merged' }); });
    const sha = 'a'.repeat(40);
    assert.equal(github.mergePr(11, { sha }).ok, true);
    assert.ok(calls[0].includes('merge_method=merge'));
    assert.ok(calls[0].includes(`sha=${sha}`));
    for (const method of ['squash', 'rebase']) {
      assert.equal(github.mergePr(11, { sha, method }).ok, false);
    }
    assert.equal(calls.length, 1, 'rewriting requests must not reach GitHub');
  });

  it('titles a train merge commit with what it carries when asked', () => {
    const calls = [];
    const github = createGithub('owner/repo', (args) => { calls.push(args); return JSON.stringify({ merged: true, sha: 'merged' }); });
    github.mergePr(11, { sha: 'a'.repeat(40), title: 'Merge #10: fix(map): keep focus', message: '#10 fix(map): keep focus' });
    assert.ok(calls[0].includes('commit_title=Merge #10: fix(map): keep focus'));
    assert.ok(calls[0].includes('commit_message=#10 fix(map): keep focus'));
  });
});

describe('train history', () => {
  const row = (number, title, headRefName) => ({ number, title, state: 'MERGED', headRefName, comments: [] });

  it('reads trains titled the new and the old way, and only train branches', () => {
    const searches = [];
    const results = {
      'chore(merge):': [row(20, 'chore(merge): #19 — fix: x', 'train/20261009T000000Z-19'), row(21, 'chore(merge): tidy', 'chore/tidy')],
      'chore(train): land': [row(10, 'chore(train): land #9', 'train/20260926T000000Z-9')],
    };
    const github = createGithub('owner/repo', (args) => {
      const search = args[args.indexOf('--search') + 1];
      searches.push(search);
      return JSON.stringify(results[Object.keys(results).find((key) => search.includes(key))] ?? []);
    });
    assert.deepEqual(github.listTrainHistory().map((pr) => pr.number), [20, 10]);
    assert.equal(searches.length, 2);
  });

  it('reports unknown history when either search cannot be read', () => {
    let call = 0;
    const github = createGithub('owner/repo', () => (call++ === 0 ? '[]' : undefined));
    assert.equal(github.listTrainHistory(), null);
  });
});


describe('a train carries only pull requests whose own CI is green', () => {
  const land = (world, argv) => runPrLand(argv, world.io, () => world.deps);
  const trains = (world) => called(world, 'openPr').map(([, { title }]) => title.match(/#\d+/g));
  const lastWord = (world, number) => world.pulls.get(number).comments.at(-1).body;
  const running = () => REQUIRED_CONTEXTS.map((name) => ({ name, status: 'IN_PROGRESS', conclusion: '', startedAt: '2026-09-26T10:01:00Z' }));
  const failedAt = (step) => () => [{ id: 1, name: 'MCP', status: 'completed', conclusion: 'failure', runner_name: 'r', steps: 3, stopped_steps: [step] }];
  const ejections = (world, number) => world.pulls.get(number).comments.filter(({ body }) => body.startsWith(EJECTED_MARKER));
  /** CodeQL's own check while its languages are still analysed, as GitHub reported it on #5116. */
  const NEUTRAL_CODEQL = { name: 'CodeQL', status: 'COMPLETED', conclusion: 'NEUTRAL', startedAt: '2026-09-26T10:00:00Z', completedAt: '2026-09-26T10:00:03Z', detailsUrl: 'https://github.com/o/r/runs/1' };

  it('hands back a queued one no run judged, as an older pr:land leaves it, and the green one rides', () => {
    const world = fakeWorld({ prs: [component(11), component(12)], queued: [11, 12], unjudged: [11] });
    assert.deepEqual(runConductor(world).landed, [12]);
    assert.deepEqual(trains(world), [['#12']]);
    assert.deepEqual(world.pulls.get(11).labels, []);
    assert.ok(lastWord(world, 11).startsWith(EJECTED_MARKER), 'an older waiter reads it as taken out and stops');
    assert.match(lastWord(world, 11), /no CI run judged `11ccccccc`.*\n\nRun `pnpm pr:land <number>` again/);
  });

  it('hands back a queued one red on its own CI, naming the check, without a train of it', () => {
    const world = fakeWorld({ prs: [component(13), component(14)], queued: [13, 14], runJobs: failedAt('Run the MCP tests') });
    world.pulls.get(13).statusCheckRollup = red(['MCP']);
    assert.deepEqual(runConductor(world).landed, [14]);
    assert.deepEqual(trains(world), [['#14']]);
    assert.match(lastWord(world, 13), /its own CI is red\.\n- MCP FAILURE https/);
  });

  it('keeps one whose own CI still runs in the queue, and lands it once green', () => {
    const world = fakeWorld({ prs: [component(15, { ownCiPolls: -5 })], queued: [15], ownCi: () => green() });
    world.pulls.get(15).statusCheckRollup = running();
    assert.deepEqual(runConductor(world).landed, [15]);
    assert.ok(world.events.filter((event) => event === 'sleep').length > 5, 'it waited for the run');
    assert.deepEqual(world.pulls.get(15).comments.filter((c) => c.body.startsWith(EJECTED_MARKER)), []);
  });

  it('keeps one between two jobs of its run, which has nothing in flight', () => {
    let reads = 3;
    const ownRuns = () => [{ id: 9, name: 'Checks', status: (reads -= 1) > 0 ? 'in_progress' : 'completed', conclusion: null }];
    const world = fakeWorld({ prs: [component(16)], queued: [16], unjudged: [16], ownRuns });
    runConductor(world);
    assert.equal(called(world, 'listWorkflowRuns').length, 3, 'it was handed back only when the run had finished');
  });

  it('runs the own CI and queues again by itself when the queue hands its pull request back', () => {
    const world = fakeWorld({ prs: [component(17)], queued: [17], unjudged: [17], mainMoves: () => ['src/change-17.ts'] });
    assert.equal(land(world, ['17']), 0);
    const order = world.calls.map(([name]) => name).filter((name) => ['removeLabel', 'markReady', 'addLabel', 'openPr'].includes(name));
    assert.deepEqual(order.slice(0, 4), ['removeLabel', 'markReady', 'addLabel', 'openPr']);
    assert.ok(world.out.some((line) => /PR #17 landed through a train/.test(line)));
  });

  it('lands the rest of a train when a push leaves one of its pull requests unjudged', () => {
    const world = fakeWorld({ prs: [component(18), component(19)], queued: [18, 19] });
    const readPr = world.deps.gh.readPr;
    world.deps.gh.readPr = (number) => {
      if (number === 2001) Object.assign(world.pulls.get(18), { headRefOid: 'f'.repeat(40), statusCheckRollup: DRAFT_ROLLUP });
      return readPr(number);
    };
    assert.deepEqual(runConductor(world).landed, [19]);
    assert.deepEqual(trains(world), [['#18', '#19'], ['#19']]);
    assert.match(lastWord(world, 18), /no CI run judged `fffffffff`/);
  });

  it('reruns a queued one the runner failed, keeps its place, and lands it once green', () => {
    for (const [first, runJobs] of [
      [unacquired(), () => UNACQUIRED_WINDOWS_JOBS],
      [red(['MCP']), failedAt('Install dependencies')],
    ]) {
      const world = fakeWorld({ prs: [component(21)], queued: [21], runJobs });
      world.pulls.get(21).statusCheckRollup = first;
      assert.deepEqual(runConductor(world).landed, [21]);
      assert.equal(called(world, 'rerunFailed').length, 1);
      assert.deepEqual(ejections(world, 21), []);
    }
  });

  it('hands a queued one back when no runner took its job in three attempts, saying it is capacity', () => {
    const world = fakeWorld({ prs: [component(22)], queued: [22], ownCi: () => unacquired(), runJobs: () => UNACQUIRED_WINDOWS_JOBS });
    world.pulls.get(22).statusCheckRollup = unacquired();
    assert.deepEqual(runConductor(world).landed, []);
    assert.equal(called(world, 'rerunFailed').length, 2);
    assert.match(lastWord(world, 22), /no runner took Lint Rust on Windows after 2 reruns/);
  });

  it('keeps a red queued one while the run\'s jobs cannot be read, or its rerun is still going', () => {
    let reads = 0;
    const world = fakeWorld({ prs: [component(23)], queued: [23], runJobs: () => ((reads += 1) < 3 ? null : failedAt('Run the MCP tests')()) });
    world.pulls.get(23).statusCheckRollup = red(['MCP']);
    runConductor(world);
    assert.equal(ejections(world, 23).length, 1, 'it was handed back once the jobs could be read');
    assert.equal(reads, 3);

    let polls = 0;
    const ownRuns = () => [{ id: 777, name: 'Checks', status: (polls += 1) < 4 ? 'in_progress' : 'completed', conclusion: null }];
    const rerun = fakeWorld({ prs: [component(24, { ownCiReruns: 1 })], queued: [24], ownRuns, runJobs: failedAt('Install dependencies') });
    rerun.pulls.get(24).statusCheckRollup = red(['MCP']);
    runConductor(rerun);
    assert.equal(polls, 4, 'the red it replaces was still listed until the rerun ended');
    assert.equal(ejections(rerun, 24).length, 1);
  });

  it('waits for CodeQL while it reports neutral, and hands back a push rather than call it red', () => {
    let reads = 0;
    const analysing = () => [{ id: 9, name: 'CodeQL', status: (reads += 1) < 6 ? 'in_progress' : 'completed', conclusion: null }];
    const world = fakeWorld({ prs: [component(25)], queued: [25], ownRuns: analysing });
    world.pulls.get(25).statusCheckRollup.push(NEUTRAL_CODEQL);
    assert.deepEqual(runConductor(world).landed, [25]);
    assert.equal(reads, 6, 'neutral passed only once the analysis had ended');

    const pushed = fakeWorld({ prs: [component(26)], queued: [26] });
    pushed.pulls.get(26).statusCheckRollup = [...DRAFT_ROLLUP, NEUTRAL_CODEQL];
    runConductor(pushed);
    assert.match(lastWord(pushed, 26), /no CI run judged/);
  });

  it('marks a draft ready whatever its checks show, and does not judge the new run by them', () => {
    for (const shown of [[...DRAFT_ROLLUP, NEUTRAL_CODEQL], red(['MCP'])]) {
      // The aggregate's old red stays the newest of its name until the new run ends.
      let reads = 0;
      const ownRuns = () => [{ id: 9, name: 'Checks', status: reads < 4 ? 'in_progress' : 'completed', conclusion: null }];
      const world = fakeWorld({ prs: [component(27, { statusCheckRollup: shown })], ownRuns, ownCi: () => ((reads += 1) < 4 ? shown : green()), runJobs: failedAt('Run the MCP tests') });
      assert.equal(land(world, ['27']), 0);
      assert.equal(called(world, 'markReady').length, 1);
      assert.equal(called(world, 'mergePr')[0][1], 27);
    }
  });

  it('stops, unqueued, when its pull request turns out to conflict, since GitHub then runs nothing', () => {
    const world = fakeWorld({ prs: [component(20)], onOwnCiRead: (pr) => { pr.mergeable = 'CONFLICTING'; } });
    assert.equal(land(world, ['20']), 1);
    assert.ok(world.out.some((line) => /stopped waiting for its own CI: it conflicts with main/.test(line)));
    assert.equal(called(world, 'addLabel').length, 0);
  });
});

describe('a macOS job no runner took', () => {
  const land = (world, argv) => runPrLand(argv, world.io, () => world.deps);
  const GREEN_AT = '2026-09-26T10:05:00Z';
  const minutesAfterGreen = (ms) => (ms - Date.parse(GREEN_AT)) / 60_000;
  const others = () => green().map((run) => ({ ...run, completedAt: GREEN_AT }));
  const row = (change = {}) => ({ ...UNACQUIRED_CHECK, status: 'QUEUED', conclusion: '', completedAt: '0001-01-01T00:00:00Z', ...change });
  const cancelled = { status: 'COMPLETED', conclusion: 'CANCELLED', completedAt: GREEN_AT };
  const jobs = (change = {}, name = UNACQUIRED_CHECK.name) => () => UNACQUIRED_RUN_JOBS.map((job) => (job.name === UNACQUIRED_CHECK.name ? { ...job, name, status: 'queued', conclusion: null, ...change } : job));
  const unfinished = () => [{ id: UNACQUIRED_RUN_ID, name: 'Windows x64 Beta Check', path: 'w.yml', status: 'in_progress', conclusion: null }];
  /** When each merge happened, in minutes after every other check was green. */
  const mergesOf = (world) => {
    const at = [];
    const mergePr = world.deps.gh.mergePr;
    world.deps.gh.mergePr = (number, ...rest) => {
      at.push(minutesAfterGreen(world.deps.now()));
      return mergePr(number, ...rest);
    };
    return at;
  };

  for (const [title, check, runJobs, runs] of [
    ['still queued', row(), jobs(), unfinished],
    ['cancelled by GitHub for want of one', row(cancelled), jobs({ status: 'completed', conclusion: 'cancelled' }), () => []],
  ]) {
    it(`lets a train land ten minutes after everything else is green, not before: ${title}`, () => {
      const world = fakeWorld({ prs: [component(61)], queued: [61], ci: () => [...others(), check], runs, runJobs });
      const at = mergesOf(world);
      assert.deepEqual(runConductor(world).landed, [61]);
      assert.ok(at[0] >= 10 && at[0] < 11, `merged after ${at[0]} minutes`);
      assert.equal(called(world, 'rerunFailed').length, 0);
      const said = /macOS was not checked before this merge: no runner took Lint Rust on macOS/;
      assert.ok(world.out.some((line) => said.test(line)));
      assert.ok(world.pulls.get(61).comments.some(({ body }) => body.startsWith(LANDED_MARKER) && said.test(body)));
    });
  }

  it('lets a pull request merge directly after the same ten minutes, and says so on it', () => {
    const world = fakeWorld({ prs: [component(62)], ownCi: () => [...others(), row()], ownRuns: unfinished, runJobs: jobs() });
    const at = mergesOf(world);
    assert.equal(land(world, ['62']), 0);
    assert.equal(called(world, 'mergePr')[0][1], 62);
    assert.ok(at[0] >= 10 && at[0] < 11, `merged after ${at[0]} minutes`);
    assert.match(world.pulls.get(62).comments.at(-1).body, /^macOS was not checked before this merge/);
  });

  it('is awaited once a runner took it, even while the rollup still reads queued, and its failure refuses', () => {
    let reads = 0;
    const ci = () => [...others(), (reads += 1) < 60 ? row() : row({ status: 'COMPLETED', conclusion: 'FAILURE', completedAt: GREEN_AT })];
    const taken = jobs({ status: 'in_progress', runner_name: 'GitHub Actions 7', steps: 3 });
    const world = fakeWorld({ prs: [component(63)], queued: [63], ci, runs: unfinished, runJobs: taken });
    assert.deepEqual(runConductor(world).landed, []);
    assert.ok(reads >= 60, 'it waited half an hour for the job');
    assert.match(world.pulls.get(63).comments.at(-1).body, /Lint Rust on macOS FAILURE/);
  });

  it('is awaited when an earlier attempt had a runner, since its rerun only queues it again', () => {
    const failed = row({ status: 'COMPLETED', conclusion: 'FAILURE', completedAt: GREEN_AT });
    const ran = jobs({ status: 'completed', conclusion: 'failure', runner_name: 'r', steps: 9, stopped_steps: ['Install cargo-nextest'] });
    const attempts = (run, attempt) => (attempt === 1 ? ran() : jobs()());
    const rerunQueues = (n, reruns) => [...others(), reruns === 0 ? failed : row()];
    const own = fakeWorld({ prs: [component(66)], ownCi: rerunQueues, ownRuns: unfinished, runJobs: attempts });
    assert.equal(land(own, ['66', '--timeout-minutes=60']), 1);
    const train = fakeWorld({ prs: [component(67)], queued: [67], ci: rerunQueues, runs: unfinished, runJobs: attempts });
    assert.deepEqual(runConductor(train).landed, []);
    for (const world of [own, train]) {
      assert.equal(called(world, 'rerunFailed').length, 1);
      assert.equal(called(world, 'mergePr').length, 0);
    }
  });

  it('waits ten minutes from its own queue time when that came after the last other check', () => {
    const queuedAt = '2026-09-26T10:20:00Z';
    const world = fakeWorld({ prs: [component(68)], queued: [68], ci: () => [...others(), row()], runs: unfinished, runJobs: jobs({ created_at: queuedAt }) });
    const at = mergesOf(world);
    assert.deepEqual(runConductor(world).landed, [68]);
    assert.ok(at[0] >= 25 && at[0] < 26, `merged ${at[0]} minutes after the others were green`);
  });

  it('is awaited while its attempts, or the head\'s runs, cannot be read', () => {
    for (const unreadable of [{ runs: unfinished, runJobs: () => null }, { runs: () => [], runJobs: () => null }, { runs: () => null, runJobs: jobs() }]) {
      for (const check of [row(), row(cancelled)]) {
        const world = fakeWorld({ prs: [component(69)], queued: [69], ci: () => [...others(), check], ...unreadable });
        assert.equal(runConductor(world).state, 'aborted', 'the train timed out waiting');
        assert.equal(called(world, 'mergePr').length, 0);
        assert.equal(world.pulls.get(69).labels.length, 1, 'it stays queued');
      }
    }
  });

  it('is read again while a green train waits for its parent, and a failure is judged before the parent lands', () => {
    let world;
    const minute = () => (world.deps.now() - Date.parse('2026-09-26T10:00:00Z')) / 60_000;
    const inProgress = () => others().map((run) => ({ ...run, status: 'IN_PROGRESS', conclusion: '' }));
    const failed = row({ status: 'COMPLETED', conclusion: 'FAILURE', completedAt: GREEN_AT });
    const ci = ([number]) => (number === 70 ? (minute() < 40 ? inProgress() : others()) : [...others(), minute() < 25 ? row() : failed]);
    const runJobs = () => (minute() < 25 ? jobs()() : jobs({ status: 'completed', conclusion: 'failure', runner_name: 'r', steps: 9, stopped_steps: ['Lint Rust with clippy'] })());
    world = fakeWorld({ prs: [component(70), component(71)], queued: [70, 71], ci, runs: ([number]) => (number === 71 && minute() < 25 ? unfinished() : []), runJobs });
    assert.deepEqual(runConductor(world, { batch: 1 }).landed, [70]);
    const line = (pattern) => world.out.findIndex((text) => pattern.test(text));
    assert.ok(line(/train #2002 is red without a rerun/) !== -1);
    assert.ok(line(/train #2002 is red without a rerun/) < line(/train #2001 merged/), 'it was read while the parent ran');
  });

  it('is read once more under the lock, right before either kind of merge', () => {
    const failed = row({ status: 'COMPLETED', conclusion: 'FAILURE', completedAt: GREEN_AT });
    // Its failure shows the moment the lander takes the lock both merges run under.
    let locked = false;
    const failsAtTheLock = (world, number) => {
      const { takeLock, readPr } = world.deps.gh;
      locked = false;
      world.deps.gh.takeLock = (ref, ...rest) => {
        if (ref === FAST_LOCK_REF) locked = true;
        return takeLock(ref, ...rest);
      };
      world.deps.gh.readPr = (asked) => {
        const pr = readPr(asked);
        return locked && asked === number ? { ...pr, statusCheckRollup: [...others(), failed] } : pr;
      };
    };
    const ran = jobs({ status: 'completed', conclusion: 'failure', runner_name: 'r', steps: 9, stopped_steps: ['Lint Rust with clippy'] });
    const runJobs = () => (locked ? ran() : jobs()());
    const train = fakeWorld({ prs: [component(72)], queued: [72], ci: () => [...others(), row()], runs: unfinished, runJobs });
    failsAtTheLock(train, 2001);
    assert.deepEqual(runConductor(train).landed, []);
    const direct = fakeWorld({ prs: [component(73)], ownCi: others, runJobs });
    failsAtTheLock(direct, 73);
    assert.equal(land(direct, ['73', '--timeout-minutes=60']), 1);
    for (const world of [train, direct]) assert.equal(called(world, 'mergePr').length, 0);
  });

  it('refuses at once when it failed, or was cancelled after it ran steps', () => {
    for (const [check, runJobs] of [
      [row({ status: 'COMPLETED', conclusion: 'FAILURE', completedAt: GREEN_AT }), jobs({ status: 'completed', conclusion: 'failure', runner_name: 'r', steps: 9, stopped_steps: ['Lint Rust with clippy'] })],
      [row(cancelled), jobs({ status: 'completed', conclusion: 'cancelled', runner_name: 'r', steps: 4 })],
    ]) {
      const world = fakeWorld({ prs: [component(64)], queued: [64], ci: () => [...others(), check], runJobs });
      assert.deepEqual(runConductor(world).landed, [], check.conclusion);
      assert.match(world.pulls.get(64).comments.at(-1).body, /Lint Rust on macOS/);
    }
  });

  it('never lets another system\'s job go unchecked, nor its own while another job runs', () => {
    const windows = { ...row(), name: 'Lint Rust on Windows' };
    for (const [check, runJobs] of [
      [[windows], jobs({}, 'Lint Rust on Windows')],
      [[row(), { ...windows, status: 'IN_PROGRESS' }], jobs()],
    ]) {
      const world = fakeWorld({ prs: [component(65)], queued: [65], ci: () => [...others(), ...check], runs: unfinished, runJobs });
      const result = runConductor(world);
      assert.deepEqual([result.state, result.landed], ['aborted', []], 'it waited until the train timed out');
      assert.equal(called(world, 'mergePr').length, 0);
    }
  });
});

describe('a job no runner ever took is runner capacity, not a verdict on the code', () => {
  const land = (world, argv) => runPrLand(argv, world.io, () => world.deps);
  const recordedJobs = () => UNACQUIRED_WINDOWS_JOBS;
  // The same job, cancelled after a runner took it and ran steps: a run something stopped.
  const ranThenCancelled = () => UNACQUIRED_WINDOWS_JOBS.map((job) => (job.id === 149496992291 ? { ...job, runner_name: 'GitHub Actions 1000109213', steps: 4 } : job));
  const mcpRed = () => red(['MCP'], UNACQUIRED_RUN_ID);

  it('reruns a run shaped like train #4333\'s on the unchanged head instead of ejecting, and keeps the --flaky rerun', () => {
    // Attempt 1 is the recording; attempt 2 an MCP failure named --flaky, which its one rerun settles.
    const ci = (numbers, reruns) => (reruns === 0 ? unacquired() : reruns === 1 ? mcpRed() : green());
    const world = fakeWorld({ prs: [component(4320)], queued: [4320], ci, runJobs: recordedJobs });
    assert.deepEqual(runConductor(world, { flaky: ['MCP'] }).landed, [4320]);
    assert.deepEqual(called(world, 'rerunFailed').map(([, id]) => String(id)), [String(UNACQUIRED_RUN_ID), String(UNACQUIRED_RUN_ID)]);
    assert.equal(called(world, 'openPr').length, 1, 'the same train reran; nothing requeued');
    assert.ok(world.out.some((line) => /Lint Rust on Windows was cancelled before any runner took it; rerunning run 48642893325 on the same head \(1 of 2\)/.test(line)));
    assert.ok(!world.pulls.get(4320).comments.some((c) => c.body.startsWith(EJECTED_MARKER)));
  });

  it('reruns a train of several pull requests instead of splitting it', () => {
    const world = fakeWorld({ prs: [component(4321), component(4322)], queued: [4321, 4322], ci: (numbers, reruns) => (reruns === 0 ? unacquired() : green()), runJobs: recordedJobs });
    assert.deepEqual(runConductor(world, { speculate: false }).landed, [4321, 4322]);
    assert.equal(called(world, 'openPr').length, 1);
  });

  it('settles red after two reruns, naming runner capacity rather than the code', () => {
    const world = fakeWorld({ prs: [component(4323)], queued: [4323], ci: () => unacquired(), runJobs: recordedJobs });
    assert.deepEqual(runConductor(world).landed, []);
    assert.equal(called(world, 'rerunFailed').length, 2);
    assert.ok(world.out.some((line) => /no runner took Lint Rust on Windows after 2 reruns; settling it as red for runner capacity, not the code/.test(line)));
    const note = world.pulls.get(4323).comments.at(-1).body;
    assert.ok(note.startsWith(EJECTED_MARKER));
    assert.match(note, /Lint Rust on Windows CANCELLED before any runner took it, 3 attempts \(runner capacity, not the code\)/);
  });

  it('keeps settling a job cancelled after it ran steps as red, with no rerun', () => {
    const world = fakeWorld({ prs: [component(4324)], queued: [4324], ci: () => unacquired(), runJobs: ranThenCancelled });
    assert.deepEqual(runConductor(world).landed, []);
    assert.equal(called(world, 'rerunFailed').length, 0);
    assert.ok(world.out.some((line) => /red without a rerun: nothing failed, so nothing a rerun would judge/.test(line)));
  });

  it('keeps today\'s red when the run\'s jobs cannot be read', () => {
    const world = fakeWorld({ prs: [component(4325)], queued: [4325], ci: () => unacquired() });
    assert.deepEqual(runConductor(world).landed, []);
    assert.equal(called(world, 'rerunFailed').length, 0);
  });

  it('reruns a pull request\'s own run on the unchanged head and merges it', () => {
    const world = fakeWorld({ prs: [component(4326)], ownCi: (n, reruns) => (reruns === 0 ? unacquired() : green()), runJobs: recordedJobs });
    assert.equal(land(world, ['4326']), 0);
    assert.equal(called(world, 'rerunFailed').length, 1);
    assert.equal(called(world, 'mergePr')[0][1], 4326);
  });

  it('keeps the own run\'s one --flaky rerun after a runner rerun', () => {
    const ownCi = (n, reruns) => (reruns === 0 ? unacquired() : reruns === 1 ? mcpRed() : green());
    const world = fakeWorld({ prs: [component(4327)], ownCi, runJobs: recordedJobs });
    assert.equal(land(world, ['4327', '--flaky=MCP']), 0);
    assert.equal(called(world, 'rerunFailed').length, 2);
    assert.equal(called(world, 'mergePr')[0][1], 4327);
  });

  it('stops waiting on its own run after two reruns, naming runner capacity', () => {
    const world = fakeWorld({ prs: [component(4328)], ownCi: () => unacquired(), runJobs: recordedJobs });
    assert.equal(land(world, ['4328']), 1);
    assert.equal(called(world, 'rerunFailed').length, 2);
    assert.ok(world.out.some((line) => /stopped waiting for its own CI: no runner took Lint Rust on Windows after 2 reruns of run 48642893325; that is runner capacity, not the code/.test(line)));
  });
});

describe('main requires only `Required checks`, an aggregate that reads the lanes', () => {
  // Today's protection (`required_status_checks` of main): one context, whose one step reads the
  // lanes' results. The lanes it reads decide a rerun; it does not.
  const land = (world, argv) => runPrLand(argv, world.io, () => world.deps);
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

  it('reruns a lone train whose lane failed at Install dependencies, and ejects one that failed at a test', () => {
    const train = (step) => fakeWorld({ prs: [component(4401)], queued: [4401], ci: (n, reruns) => (reruns === 0 ? liveRed(604) : liveGreen()), runJobs: liveJobs(step) });
    const setup = train('Install dependencies');
    assert.deepEqual(runConductor(setup, {}, AGGREGATE).landed, [4401]);
    assert.equal(called(setup, 'rerunFailed').length, 1);
    const tested = train('Run affected MCP boundary evidence');
    assert.deepEqual(runConductor(tested, {}, AGGREGATE).landed, []);
    assert.equal(called(tested, 'rerunFailed').length, 0);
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
      const broke = runSharedTests({ ...apart, contractCommands: [['node', ['-e', "process.exit(require('node:fs').readFileSync('scripts/b.mjs', 'utf8').includes('3') ? 1 : 0)"]]] });
      assert.equal(broke.state, 'failed', 'a contract that reads the merged tree from disk fails it, though nothing imports it');
      assert.equal(execFileSync('git', ['worktree', 'list'], { cwd: root, encoding: 'utf8' }).trim().split('\n').length, 1, 'every trial worktree is removed');
    } finally {
      rmSync(root, { recursive: true, force: true });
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
    const always = ['node scripts/docs-vault/build-docs-vault.mjs', 'node scripts/i18n/build-messages.mjs', 'pnpm exec vitest run tests/contract'];
    assert.deepEqual(lines(plan), [...always, 'pnpm exec vitest run src/ab.test.ts', 'node --test scripts/n.test.mjs']);
    assert.deepEqual(lines({ unit: [], node: [] }), always);
    const typed = sharedTestCommands({ unit: [], node: [], typecheck: true }).map(([program, args]) => [program, ...args].join(' '));
    assert.deepEqual(typed.slice(3), ['tsconfig.app.json', 'tsconfig.node.json', 'tsconfig.test.json'].map((project) => `pnpm exec tsc -p ${project} --incremental false`));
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
      writeFileSync(join(root, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\n");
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

    it('runs when its TypeScript imports a file main changed, and a failure takes the train', () => {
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

    it("takes the train when the checkout's lockfile differs from the trial merge's", () => {
      const { root, main, head } = typedRepo();
      try {
        writeFileSync(join(root, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\nchanged: true\n");
        const result = runSharedTests({ repo: root, main, head, prFiles: ['src/b.ts'], mainFiles: ['src/a.ts'], typecheckCommands: PASS, contractCommands: CONTRACTS_PASS });
        assert.equal(result.state, 'error');
        assert.match(result.detail, /pnpm-lock\.yaml differs from the trial merge's/);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });

    it('registers the trial worktree removal for a signal, and unregisters it once removed', () => {
      const { root, main, head } = typedRepo();
      try {
        const handlers = new Set();
        let seen = 0;
        const onExit = (handler) => {
          handlers.add(handler);
          seen += 1;
          return () => handlers.delete(handler);
        };
        runSharedTests({ repo: root, main, head, prFiles: ['src/b.ts'], mainFiles: ['src/a.ts'], typecheckCommands: PASS, contractCommands: CONTRACTS_PASS, onExit });
        assert.equal(seen, 1);
        assert.equal(handlers.size, 0);
        assert.equal(execFileSync('git', ['worktree', 'list'], { cwd: root, encoding: 'utf8' }).trim().split('\n').length, 1, 'the trial worktree is removed');
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });
  });
});

describe('the fast checks before a landing spends CI', () => {
  const FAILED = { state: 'failed', seconds: 21, commands: ['pnpm knip'], unfinished: [], onMain: [], failures: [{ name: 'pnpm knip', lines: ['[dead-code] ratchet addition: scripts/x.mjs:y'] }] };
  const spent = (world) => ['markReady', 'addLabel', 'takeLock', 'createBranch', 'openPr', 'comment', 'removeLabel'].flatMap((name) => called(world, name));

  for (const [title, argv, extra] of [
    ['a draft about to run its own CI', ['11'], {}],
    ['a pull request about to be queued', ['11', '--no-wait'], {}],
    ['a pull request sent straight to the train', ['11', '--no-fast'], {}],
    ['`pnpm pr:ci`', ['--ci', '11'], {}],
    ['a draft that must take the train', ['11'], { mainMoves: () => ['src/change-11.ts'] }],
  ]) {
    it(`refuse ${title}, and touch neither GitHub nor the queue`, () => {
      const world = fakeWorld({ prs: [component(11), component(12)], queued: argv.includes('--no-wait') ? [12] : [], fastChecks: () => FAILED, ...extra });
      assert.equal(runPrLand(argv, world.io, () => world.deps), 1, world.out.join('\n'));
      assert.deepEqual(spent(world), []);
      assert.equal(world.pulls.get(12).state, 'OPEN');
      const said = world.out.join('\n');
      assert.match(said, /PR #11 fails a fast check that passes on main \(21 s\)/);
      assert.match(said, /\$ pnpm knip\n.*\[dead-code\] ratchet addition/);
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

  it('do not run for a green head that merges directly, nor for one already queued', () => {
    const direct = fakeWorld({ prs: [component(11, { isDraft: false, statusCheckRollup: green() })], fastChecks: () => FAILED });
    assert.equal(runPrLand(['11'], direct.io, () => direct.deps), 0);
    const queued = fakeWorld({ prs: [component(11)], queued: [11], fastChecks: () => FAILED });
    assert.equal(runPrLand(['11'], queued.io, () => queued.deps), 0);
    assert.deepEqual([called(direct, 'fastChecks').length, called(queued, 'fastChecks').length], [0, 0]);
  });

  it("select only the plan's lanes that read files, those first, or are Node's own tests", () => {
    const scripts = {
      'test:quick': 'node --test scripts/a.test.mjs', 'test:both': 'pnpm test:quick && node --test scripts/b.test.mjs',
      'test:desktop:bridge': 'pnpm exec vitest run src/a && node scripts/ci/rust-test.mjs --workspace', 'rust:test': 'node scripts/ci/rust-test.mjs',
      'test:desktop:check': 'node --test scripts/slow.test.mjs', 'test:vault:audit': 'node --test scripts/program.test.mjs', typecheck: 'tsc -b',
      'docs:move': 'node scripts/docs/move-doc.mjs', 'decisions:check': 'node scripts/records/check-decision-record.mjs',
      'test:sleeps': 'node --test scripts/quality/sleeps.test.mjs', 'sleeps:check': 'node scripts/quality/sleeps.mjs',
      'vault:audit': 'node scripts/vault/audit.mjs', 'acp:registry:check': 'node scripts/registry-snapshots/build-acp-registry.mjs --check',
    };
    const reads = ["pnpm decisions:check -- --base='abc'", 'pnpm docs:move -- --check'];
    const kept = ['pnpm test:quick', 'pnpm test:both', 'pnpm exec node --test scripts/c.test.mjs', 'node --test scripts/d.test.mjs', 'pnpm test:sleeps && pnpm sleeps:check'];
    assert.deepEqual(fastGates([
      ...kept, ...reads, 'pnpm vault:audit', 'pnpm acp:registry:check', 'pnpm sleeps:check && pnpm vault:audit', 'pnpm typecheck', 'pnpm test:desktop:bridge', 'pnpm rust:test', 'pnpm test:quick && pnpm rust:test', 'pnpm test:desktop:check',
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
