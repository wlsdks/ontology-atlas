import assert from 'node:assert/strict';
import test from 'node:test';

import { buildImpactPlan, commandLoads, decide, decodePlan, encodeLanePlan, FULL_LANE_COMMANDS, isRelatedSweep, reuseTreeVerdict } from './classify-change.mjs';
import { commandsForLane, MACOS_ONLY_GATE_COMMANDS, runCiLane, runCommands, runMachine } from './run-ci-lane.mjs';
import { MERGE_SMOKE_SPECS } from './merge-smoke-specs.mjs';
import { changedFiles, relatedArguments } from './vitest-related-changed.mjs';

test('verified main reuse emits no duplicate commands in any required lane', () => {
  const full = buildImpactPlan({ files: ['scripts/ci/classify-change.mjs'] });
  const plan = reuseTreeVerdict(full, { eventName: 'repository_dispatch', run: '12', head: 'b'.repeat(40), tree: 'c'.repeat(40) });
  for (const lane of ['change', 'gates', 'unit', 'mcp', 'e2e', 'static', 'web']) {
    for (const shard of ['1/3', '2/3', '3/3']) {
      assert.deepEqual(commandsForLane({ lane, plan, shard, eventName: 'repository_dispatch' }), [], `${lane} ${shard}`);
    }
  }
  assert.ok(commandsForLane({ lane: 'gates', plan: full, eventName: 'repository_dispatch' }).length > 0);
});

/** The plan of a change nothing reads from the disk, or whose sweep joins no affected run. */
const withUnit = (plan, unit) => ({ ...plan, lanes: { ...plan.lanes, unit: { ...plan.lanes.unit, ...unit } } });

test('affected unit lane uses the module graph beside the whole contract suite', () => {
  const plan = withUnit(buildImpactPlan({ files: ['src/widgets/docs-vault/ui/DocsVaultEditor.tsx'] }), { extraCommands: [] });
  const commands = commandsForLane({ lane: 'unit', plan, base: 'abc123', shard: '1/3' });

  assert.ok(!commands.includes('pnpm knip'), 'the whole-graph analyzer runs after the merge');
  assert.ok(
    commands.includes(
      "node scripts/ci/vitest-related-changed.mjs --changed='abc123' -- --passWithNoTests --exclude='tests/contract/**' --project=contract-node --project=contract-node-isolated --project=unit-node --project=unit-node-isolated --project=jsdom --project=jsdom-forks --shard=1/3",
    ),
  );
  assert.equal(commands.filter((command) => command.startsWith('pnpm exec vitest run tests/contract --project=contract-node ')).length, 1, commands.join('\n'));
});

test('a related sweep is split across every shard and leaves the measurement project out', () => {
  const plan = withUnit(buildImpactPlan({ files: ['messages/en/library.json'] }), { affected: false, mode: 'focused' });
  for (const shard of ['1/3', '2/3', '3/3']) {
    const sweep = commandsForLane({ lane: 'unit', plan, base: 'abc123', shard }).filter((command) => command.startsWith('pnpm exec vitest related '));
    assert.equal(sweep.length, 1, shard);
    assert.ok(sweep[0].endsWith(`--project=contract-node --project=contract-node-isolated --project=unit-node --project=unit-node-isolated --project=jsdom --project=jsdom-forks --shard=${shard}`), sweep[0]);
  }
});

test('an affected run and a related sweep with its options are one Vitest invocation per shard', () => {
  const plan = buildImpactPlan({ files: ['messages/en/library.json', 'src/widgets/docs-vault/ui/DocsVaultEditor.tsx'] });
  assert.equal(plan.lanes.unit.affected, true);
  const sources = [...new Set(plan.lanes.unit.extraCommands.filter(isRelatedSweep).flatMap((command) => command.split(' ').slice(7)))];
  for (const source of ['messages/en.json', 'src/shared/lib/open-vault/no-name-matching.contract.test.ts']) assert.ok(sources.includes(source), source);
  for (const shard of ['1/3', '2/3', '3/3']) {
    const commands = commandsForLane({ lane: 'unit', plan, base: 'abc123', shard });
    const sweeps = commands.filter((command) => / vitest (?:run --changed|related )|vitest-related-changed/.test(command));
    assert.deepEqual(sweeps, [
      `node scripts/ci/vitest-related-changed.mjs --changed='abc123' -- --passWithNoTests --exclude='tests/contract/**' ${sources.join(' ')} --project=contract-node --project=contract-node-isolated --project=unit-node --project=unit-node-isolated --project=jsdom --project=jsdom-forks --shard=${shard}`,
    ], shard);
  }
});

test('a related sweep with a quoted source after plain ones is planned at once and joins the affected sweep', () => {
  // Many plain sources, then a route path quoted for its `$`: one pattern over the whole list hung
  // every unit shard on this before its first line.
  const plan = buildImpactPlan({ files: ['src/app/providers/AppShell.tsx'] });
  assert.equal(plan.lanes.unit.affected, true);
  const plain = Array.from({ length: 40 }, (_, index) => `messages/en/part-${index}.json`).join(' ');
  plan.lanes.unit.extraCommands = [`pnpm exec vitest related --run --passWithNoTests --exclude='tests/contract/**' ${plain} 'src/app/routes/$locale/_app/changes.tsx'`];
  for (const shard of ['1/3', '2/3', '3/3']) {
    const commands = commandsForLane({ lane: 'unit', plan, base: 'abc123', shard });
    const joined = commands.filter((command) => command.includes("'src/app/routes/$locale/_app/changes.tsx'"));
    assert.equal(joined.length, 1, shard);
    assert.ok(joined[0].includes('vitest-related-changed') && joined[0].endsWith(`--shard=${shard}`), joined[0]);
  }
});

test('a pull request runs the near tests, and only main tries a failed test again', () => {
  const files = ['src/widgets/docs-vault/ui/DocsVaultEditor.tsx'];
  const unit = (eventName, plan) => commandsForLane({ lane: 'unit', plan, base: 'abc123', eventName }).filter((command) => / --project=/.test(command));
  const decided = (eventName) => decide({ base: 'abc123', head: 'def456', files, eventName });
  for (const [eventName, near, again] of [['pull_request', true, false], ['repository_dispatch', false, true]]) {
    const commands = unit(eventName, decodePlan(encodeLanePlan(decided(eventName))));
    assert.equal(commands.length, 2, eventName);
    assert.equal(commands[0].includes(' --near -- '), near, commands[0]);
    assert.ok(commands.every((command) => command.startsWith('node scripts/ci/failed-once.mjs ') === again), eventName);
  }
});

test('an affected unit plan still runs an extra command that is not a related sweep', () => {
  const plan = buildImpactPlan({ files: ['src/widgets/docs-vault/ui/DocsVaultEditor.tsx'] });
  assert.equal(plan.lanes.unit.affected, true);
  const named = 'pnpm exec vitest run src/shared/lib/agent-activity/vault-shape-events.test.ts';
  plan.lanes.unit.extraCommands = [...plan.lanes.unit.extraCommands, named];
  assert.ok(commandsForLane({ lane: 'unit', plan, base: 'abc123', shard: '1/3' }).some((command) => command.startsWith(named)));
});

test('the joined sweep reads the changed files the way --changed does, each file once', () => {
  const calls = [];
  const git = (args) => {
    calls.push(args.join(' '));
    return { diff: 'src/a.ts\nsrc/b.ts\n', 'diff --cached': 'src/b.ts\n', 'ls-files': 'src/c.ts\n' }[args[0] === 'diff' && args[1] === '--cached' ? 'diff --cached' : args[0]];
  };
  const changed = changedFiles('abc123', git);
  assert.deepEqual(calls, ['diff --name-only abc123...HEAD', 'diff --cached --name-only', 'ls-files --other --modified --exclude-standard']);
  assert.deepEqual(relatedArguments(changed, ['messages/en.json', '--shard=1/3']), [
    'exec', 'vitest', 'related', '--run', 'src/a.ts', 'src/b.ts', 'src/c.ts', 'messages/en.json', '--shard=1/3',
  ]);
});

/**
 * Sharding the unit lane is safe only if what gets split is a file sweep: `pnpm knip` walks the
 * whole dependency graph, and a third of the files would report two thirds of the exports as
 * unused.
 */
test('sharding the unit lane splits the file sweeps and keeps whole-graph checks on shard 1', () => {
  const plan = buildImpactPlan({ files: ['src/widgets/docs-vault/ui/DocsVaultEditor.tsx'] });
  const of = (shard) => commandsForLane({ lane: 'unit', plan, base: 'abc123', shard });

  for (const shard of ['2/3', '3/3']) {
    const commands = of(shard);
    assert.ok(!commands.includes('pnpm knip'), `knip must not run on shard ${shard}`);
    assert.ok(commands.every((command) => command.includes(`--shard=${shard}`)));
    assert.ok(commands.some((command) => command.startsWith('pnpm exec vitest run tests/contract ') && command.endsWith(`--shard=${shard}`)));
  }

  // Every Vitest file the unsharded lane would have run is covered exactly once
  // across the three shards, and no shard is empty.
  for (const shard of ['1/3', '2/3', '3/3']) {
    assert.ok(of(shard).length > 0, `shard ${shard} has nothing to do`);
  }

  const full = buildImpactPlan({ files: [], forceFull: true });
  assert.deepEqual(commandsForLane({ lane: 'unit', plan: full, shard: '2/3' }), [
    'pnpm exec vitest run --project=contract-node --project=contract-node-isolated --project=unit-node --project=unit-node-isolated --project=jsdom --project=jsdom-forks --shard=2/3',
  ]);
  assert.deepEqual(commandsForLane({ lane: 'unit', plan: full, shard: '1/3' }), [
    'pnpm knip',
    'pnpm exec vitest run --project=contract-node --project=contract-node-isolated --project=unit-node --project=unit-node-isolated --project=jsdom --project=jsdom-forks --shard=1/3',
  ]);
});

test('every shard repeats its share of the changed tests on a pull request, and nowhere without one', () => {
  const plans = [
    buildImpactPlan({ files: ['src/shared/lib/keyboard/menu-keys.test.ts'] }),
    buildImpactPlan({ files: ['scripts/ci/rerun-lost-jobs.test.mjs'] }),
    buildImpactPlan({ files: ['src/a.test.ts'], forceFull: true }),
  ];
  const repeats = (options) => commandsForLane({ lane: 'unit', ...options }).filter((command) => command.includes('tests:repeat-changed'));
  for (const plan of plans) {
    assert.notEqual(plan.lanes.unit.mode, 'skip');
    for (const shard of ['1/3', '2/3', '3/3']) {
      assert.deepEqual(repeats({ plan, base: 'origin/main', shard }), [`pnpm tests:repeat-changed --base='origin/main' --shard=${shard}`]);
    }
    assert.deepEqual(repeats({ plan, base: 'origin/main', shard: '1/3', eventName: 'repository_dispatch' }), []);
    // A full run started by hand has no base, and the workflow then passes a bare `origin/`.
    assert.deepEqual(repeats({ plan, base: 'origin/', shard: '1/3', eventName: 'workflow_dispatch' }), []);
  }
});

/* A ratio's result depends on which files share its runner, so this pins the shape, not the strings. */
test('the measurement files never ride a unit runner, and run once in their own lane', () => {
  const plans = [
    buildImpactPlan({ files: ['src/shared/lib/open-vault/validation-protocol.ts'] }),
    buildImpactPlan({ files: [], forceFull: true }),
  ];
  for (const plan of plans) {
    for (const shard of ['1/3', '2/3', '3/3']) {
      for (const command of commandsForLane({ lane: 'unit', plan, base: 'abc123', shard })) {
        assert.ok(!command.includes('test:perf') && !command.includes('--project=perf'),
          `a unit shard may not run the measurement project: ${command}`);
        if (command.startsWith('pnpm exec vitest run') && command.includes('--shard=')) {
          assert.ok(
            command.includes('--project=contract-node --project=contract-node-isolated --project=unit-node --project=unit-node-isolated --project=jsdom --project=jsdom-forks'),
            `a sharded sweep may not pick up measurement files: ${command}`,
          );
        }
      }
    }
    const perf = commandsForLane({ lane: 'perf', plan, base: 'abc123' });
    assert.equal(perf.length, 1, 'the measurement lane is one command');
    assert.ok(perf[0].startsWith('pnpm test:perf'), perf[0]);
    assert.ok(!perf[0].includes('--shard'), 'the measurement lane is never sharded');
  }
});

test('the perf lane lets Vitest choose affected files, and runs all of them on a full plan', () => {
  const affected = buildImpactPlan({ files: ['src/shared/lib/open-vault/validation-protocol.ts'] });
  assert.deepEqual(commandsForLane({ lane: 'perf', plan: affected, base: 'abc123' }), [
    "pnpm test:perf --changed='abc123' --passWithNoTests",
  ]);
  assert.throws(() => commandsForLane({ lane: 'perf', plan: affected }), /comparison base/);
  const full = buildImpactPlan({ files: [], forceFull: true });
  assert.deepEqual(commandsForLane({ lane: 'perf', plan: full, base: 'abc123' }), ['pnpm test:perf']);
  const docs = buildImpactPlan({ files: ['docs/DESIGN-SYSTEM.md'] });
  assert.deepEqual(commandsForLane({ lane: 'perf', plan: docs, base: 'abc123' }), []);
});

test('before merge every shard balances the mapped specs with the merge smoke set', () => {
  const plan = buildImpactPlan({
    files: ['src/widgets/docs-vault/ui/DocsVaultEditor.tsx'],
  });
  assert.equal(plan.lanes.e2e.mode, 'targeted');
  for (const shard of ['1/8', '8/8']) {
    const commands = commandsForLane({ lane: 'e2e', plan, shard });
    assert.equal(commands.length, 1);
    assert.match(commands[0], new RegExp(`run-playwright-ci\\.mjs --shard=${shard} `));
    for (const file of ['docs-deeplink.spec.ts', 'document-scroll-lock.spec.ts', ...MERGE_SMOKE_SPECS]) {
      assert.ok(commands[0].includes(`--only=`) && commands[0].includes(file), `${shard} misses ${file}`);
    }
    assert.doesNotMatch(commands[0], /--project=/, 'a mapped post-merge spec must stay reachable');
  }
});

test('unmapped browser work runs the merge smoke set, not the whole suite', () => {
  const plan = buildImpactPlan({ files: ['src/views/app-only/ui/AppOnlyPage.tsx'] });
  assert.equal(plan.lanes.e2e.mode, 'smoke');
  const only = MERGE_SMOKE_SPECS.filter((file) => file !== 'web-surface-smoke.spec.ts').slice().sort();
  assert.deepEqual(commandsForLane({ lane: 'e2e', plan, shard: '2/8' }), [
    `pnpm build && PLAYWRIGHT_STATIC=1 node scripts/ci/run-playwright-ci.mjs --shard=2/8${only.map((file) => ` --only=${file}`).join('')}`,
  ]);
});

test('a mapped post-merge spec rides beside the smoke set before merge', () => {
  const plan = buildImpactPlan({ files: [
    'src/views/library/ui/questions/LibraryQuestionDesk.tsx',
    'src/views/app-only/ui/AppOnlyPage.tsx',
  ] });
  assert.equal(plan.lanes.e2e.mode, 'smoke');
  const [command] = commandsForLane({ lane: 'e2e', plan, shard: '1/8' });
  assert.match(command, / --only=library\/answers\/library-question-desk\.spec\.ts/);
});

test('a change inside the question desk folder selects the desk spec', () => {
  const plan = buildImpactPlan({ files: ['src/views/library/ui/questions/desk/DeskReport.tsx'] });
  const [command] = commandsForLane({ lane: 'e2e', plan, shard: '1/8' });
  assert.match(command, / --only=library\/answers\/library-question-desk\.spec\.ts/);
});

test('a change inside the wiki reader folder or its passage read selects the reader spec', () => {
  for (const file of [
    'src/shared/ui/citation/citation-popover.tsx',
    'src/views/library/model/reader/reader-landing.ts',
    'src/shared/lib/library/use-cited-passage.ts',
    'src/shared/lib/library/citation-tree.ts',
    'src/shared/lib/library/source-text-client.ts',
  ]) {
    const plan = buildImpactPlan({ files: [file] });
    const [command] = commandsForLane({ lane: 'e2e', plan, shard: '1/8' });
    assert.match(command, / --only=library\/wiki\/library-wiki-reader\.spec\.ts/, file);
  }
});

test('main plan retains the exhaustive Playwright sweep', () => {
  const plan = buildImpactPlan({ files: [], forceFull: true });
  assert.deepEqual(commandsForLane({ lane: 'e2e', plan, shard: '3/3' }), [
    'pnpm build && PLAYWRIGHT_STATIC=1 node scripts/ci/run-playwright-ci.mjs --shard=3/3 --exclude=contextual-meaning-editor.spec.ts --exclude=web-surface-smoke.spec.ts',
  ]);
});

test('a pull request, focused or full, names the vault nodes its change may leave stale', () => {
  for (const file of ['src/shared/lib/cn.ts', 'package.json']) {
    const at = (eventName, base) => commandsForLane({ lane: 'gates', plan: buildImpactPlan({ files: [file] }), base, eventName });
    assert.ok(at('pull_request', 'abc').includes("pnpm vault:freshness -- --base='abc'"), file);
    assert.ok(!at('repository_dispatch', 'abc').some((command) => command.startsWith('pnpm vault:freshness')), file);
  }
});

test('a full self-verifying PR still runs the decision ledger gate', () => {
  const plan = buildImpactPlan({ files: ['scripts/ci/run-ci-lane.mjs'] });
  const commands = commandsForLane({
    lane: 'gates',
    plan,
    base: 'origin/main',
    eventName: 'pull_request',
  });
  assert.equal(commands[0], "pnpm decisions:check -- --base='origin/main'");
});

test('comparison refs remain one shell argument and malformed shards fail closed', () => {
  const plan = withUnit(buildImpactPlan({ files: ['src/shared/lib/cn.ts'] }), { extraCommands: [] });
  const commands = commandsForLane({
    lane: 'unit',
    plan,
    base: "origin/main'; echo injected; '",
    shard: '1/3',
  });
  assert.ok(
    commands.includes(
      "node scripts/ci/vitest-related-changed.mjs --changed='origin/main'\"'\"'; echo injected; '\"'\"'' -- --passWithNoTests --exclude='tests/contract/**' --project=contract-node --project=contract-node-isolated --project=unit-node --project=unit-node-isolated --project=jsdom --project=jsdom-forks --shard=1/3",
    ),
  );

  const smoke = buildImpactPlan({ files: ['src/views/app-only/ui/AppOnlyPage.tsx'] });
  for (const lane of ['e2e', 'unit']) {
    assert.throws(
      () => commandsForLane({ lane, plan: smoke, base: 'abc123', shard: '1/3; echo injected' }),
      /invalid shard/,
      `${lane} accepted a malformed shard`,
    );
  }
  // A shard index past its total would silently run nothing.
  assert.throws(
    () => commandsForLane({ lane: 'unit', plan: smoke, base: 'abc123', shard: '4/3' }),
    /out of range/,
  );
});

test('the lane runner reports every independent failure', async () => {
  const seen = [];
  const status = await runCommands({
    commands: ['first', 'second', 'third'],
    stdout: { write() {} },
    stderr: { write() {} },
    spawn(command) {
      seen.push(command);
      return { status: command === 'second' ? 7 : 0 };
    },
  });

  assert.equal(status, 1);
  assert.deepEqual(seen, ['first', 'second', 'third']);
});

test('the lane starts the handed rule tests and reports the command its plan names', async () => {
  const planned = 'cargo test --manifest-path src-tauri/Cargo.toml -p source-rules --test structure_rules';
  const seen = [];
  let told = '';
  const status = await runCommands({
    commands: [planned], env: { ATLAS_SOURCE_RULES: '/programs' }, stdout: { write(text) { told += text; } }, stderr: { write() {} },
    spawn(command) { seen.push(command); return { status: 1 }; },
  });
  assert.equal(status, 1);
  assert.deepEqual(seen, ['node scripts/ci/source-rules.mjs --test structure_rules']);
  assert.match(told, new RegExp(`FAIL .*${planned}`));
});

test('lint runs beside the serial commands and its failure still fails the lane', async () => {
  const serial = [];
  const beside = [];
  const run = (lintStatus) => runCommands({
    commands: ['pnpm lint', 'first', 'second'],
    stdout: { write() {} },
    stderr: { write() {} },
    spawn(command) { serial.push(command); return { status: 0 }; },
    startBeside(command) {
      beside.push(command);
      return Promise.resolve({ status: lintStatus, output: '', started: Date.now() });
    },
  });
  assert.equal(await run(0), 0);
  assert.deepEqual(serial, ['first', 'second'], 'lint never joins the serial loop');
  assert.deepEqual(beside, ['pnpm lint']);
  assert.equal(await run(3), 1, 'a lint failure beside the lane still fails it');
  serial.length = 0;
  await runCommands({ commands: ['pnpm lint'], stdout: { write() {} }, stderr: { write() {} },
    spawn(command) { serial.push(command); return { status: 0 }; } });
  assert.deepEqual(serial, ['pnpm lint'], 'a lane of one runs it in the foreground');
});

/*
 * The Linux gates runner has no GTK headers, so the Tauri crate's Rust tests cannot build
 * there; the bridge contract belongs to hosts with a Tauri toolchain and must leave the gates lane
 * elsewhere, and only it.
 */
test('the Tauri bridge gate leaves the gates lane on a host without a Tauri toolchain', () => {
  const plan = buildImpactPlan({ files: ['src-tauri/src/lib.rs'] });
  const onMac = commandsForLane({ lane: 'gates', plan, base: 'abc123', platform: 'darwin' });
  const onLinux = commandsForLane({ lane: 'gates', plan, base: 'abc123', platform: 'linux' });

  assert.ok(onMac.includes('pnpm test:desktop:bridge'), 'macOS keeps the bridge contract');
  assert.ok(!onLinux.includes('pnpm test:desktop:bridge'), 'Linux cannot compile the crate');
  assert.deepEqual(
    onMac.filter((command) => !MACOS_ONLY_GATE_COMMANDS.includes(command)),
    onLinux,
    'nothing but the toolchain-bound command may differ between hosts',
  );
});

test('a full plan keeps every full gate on Linux, because the bridge is not among them', () => {
  const plan = buildImpactPlan({ forceFull: true });
  const gates = commandsForLane({ lane: 'gates', plan, platform: 'linux' });
  // The plain `node --test` files share one command, so Node runs them beside each other.
  assert.equal(gates.filter((command) => command.includes('node --test ')).length, 1);
  const checks = (commands) => commands.flatMap((command) => command.split('node --test ')[1]?.split(' ') ?? [command]).sort();
  assert.deepEqual(checks(gates), checks(FULL_LANE_COMMANDS.gates));
});

test('one machine runs what rewrites the tree first, the measurements last, and every other lane beside each other', async () => {
  const order = [];
  const open = new Set();
  let together = 0;
  const run = async ({ lane, commands }) => {
    order.push(`start ${commands}`);
    open.add(lane);
    together = Math.max(together, open.size);
    await new Promise(setImmediate);
    open.delete(lane);
    order.push(`end ${commands}`);
    return lane === 'mcp' ? 1 : 0;
  };
  const lanes = { gates: ['pnpm typecheck', 'pnpm docs-vault:build'], mcp: ['mcp'], unit: ['unit'], perf: ['perf'] };
  const quiet = { stdout: { write() {} }, stderr: { write() {} } };
  assert.equal(await runMachine({ lanes, run, ...quiet }), 1, 'one red lane makes the machine red');
  assert.deepEqual(order.slice(0, 2), ['start pnpm docs-vault:build', 'end pnpm docs-vault:build']);
  assert.deepEqual(order.slice(-2), ['start perf', 'end perf'], 'a red lane stops no other');
  assert.equal(together, 3);
  for (const red of ['gates', 'unit', 'perf']) {
    assert.equal(await runMachine({ lanes, run: ({ lane }) => (lane === red ? 1 : 0), ...quiet }), 1, red);
  }
  assert.equal(await runMachine({ lanes, run: () => 0, ...quiet }), 0);

  const shares = async (given) => {
    const seen = {};
    await runMachine({ lanes: given, run: ({ commands, env }) => { seen[commands[0]] = env.ATLAS_RUNS_AT_ONCE; return 0; }, ...quiet });
    return seen;
  };
  assert.deepEqual(await shares(lanes), { 'pnpm docs-vault:build': '1', 'pnpm typecheck': '3', mcp: '3', unit: '3', perf: '1' }, 'a hang limit is stretched by the lanes beside it');
  assert.deepEqual(await shares({ unit: ['unit'], perf: ['perf'] }), { unit: '1', perf: '1' });
});

test('a machine that runs every lane runs every command of the plan', () => {
  const plan = buildImpactPlan({ files: ['src-tauri/crates/map-layout/src/fit.rs', 'messages/en/library.json'] });
  const machine = (shard) => commandsForLane({ lane: 'change', plan, base: 'abc123', shard, eventName: 'repository_dispatch' });
  const lanes = (shard) => ['gates', 'mcp', 'unit', 'perf'].flatMap((lane) => commandsForLane({ lane, plan, base: 'abc123', shard, eventName: 'repository_dispatch' }));
  assert.deepEqual([...machine('1/1')].sort(), lanes('1/1').sort());
  const whole = new Set(['1/3', '2/3', '3/3'].flatMap(machine));
  for (const shard of ['1/3', '2/3', '3/3']) for (const command of lanes(shard)) assert.ok(whole.has(command), command);
});

test('a gates lane that measures the desktop budget and checks the export builds the app once', () => {
  const plan = buildImpactPlan({ files: ['vite.config.ts', 'scripts/desktop/check-desktop-performance.mjs'] });
  const commands = commandsForLane({ lane: 'gates', plan, base: 'abc123', platform: 'linux' });
  assert.ok(commands.includes('pnpm build:unless-built && pnpm desktop:perf'), commands.join('\n'));
  assert.ok(commands.includes('pnpm build:unless-built'), commands.join('\n'));
  assert.ok(!commands.some((command) => /(?:^|&& )pnpm build(?: |$)/.test(command)), 'a plain build repeats the certified one');
});

test('shared build consumers omit rebuilding and dedicated surface tests have a single owner', () => {
  const plan=buildImpactPlan({files:[],forceFull:true});
  for(const lane of ['static','web','e2e']) {
    const commands=commandsForLane({lane,plan,prebuilt:true});
    assert.ok(commands.length>0);
    assert.ok(commands.every((command)=>!command.includes('pnpm build')));
  }
  const e2e=commandsForLane({lane:'e2e',plan,prebuilt:true})[0];
  assert.match(e2e,/--exclude=web-surface-smoke.spec.ts/);
  const narrow={...plan,lanes:{...plan.lanes,e2e:{...plan.lanes.e2e,staticExport:false,webSurface:false}}};
  assert.doesNotMatch(commandsForLane({lane:'e2e',plan:narrow})[0],/--exclude/);
});

test('the lane runner appends one report line per command when CI_LANE_REPORT is set', async () => {
  const writes = [];
  const status = await runCommands({
    commands: ['ok', 'bad'],
    env: { CI_LANE_REPORT: 'report.jsonl', GITHUB_SHA: 'abc', GITHUB_RUN_ID: '42' },
    lane: 'unit',
    shard: '2/3',
    stdout: { write() {} },
    stderr: { write() {} },
    spawn: (command, options) => {
      assert.equal('CI_LANE_REPORT' in options.env, false, 'child commands must not inherit the report path');
      assert.equal(options.env.GITHUB_SHA, 'abc');
      return { status: command === 'bad' ? 1 : 0 };
    },
    appendFile: (file, text) => writes.push([file, text]),
  });
  assert.equal(status, 1);
  const lines = writes.map(([file, text]) => {
    assert.equal(file, 'report.jsonl');
    assert.ok(text.endsWith('\n'));
    return JSON.parse(text);
  });
  assert.deepEqual(lines.map(({ ms, ...rest }) => (assert.equal(typeof ms, 'number'), rest)), [
    { lane: 'unit', shard: '2/3', command: 'ok', status: 'pass', sha: 'abc', runId: '42' },
    { lane: 'unit', shard: '2/3', command: 'bad', status: 'fail', sha: 'abc', runId: '42' },
  ]);
});

test('a lane report that cannot be written is reported and never changes the verdict', async () => {
  for (const verdict of [0, 3]) {
    let errors = '';
    const status = await runCommands({
      commands: ['only'],
      env: { CI_LANE_REPORT: '/nowhere/report.jsonl' },
      stdout: { write() {} },
      stderr: { write(text) { errors += text; } },
      spawn: () => ({ status: verdict }),
      appendFile() { throw new Error('EACCES'); },
    });
    assert.equal(status, verdict === 0 ? 0 : 1);
    assert.match(errors, /could not write lane report .*EACCES/);
  }
});

test('the lane runner writes no report without CI_LANE_REPORT', async () => {
  let wrote = false;
  await runCommands({
    commands: ['only'],
    env: {},
    stdout: { write() {} },
    stderr: { write() {} },
    spawn: () => ({ status: 0 }),
    appendFile() { wrote = true; },
  });
  assert.equal(wrote, false);
});

test('a command run beside the lane is reported with its own status and duration', async () => {
  const writes = [];
  const status = await runCommands({
    commands: ['pnpm lint', 'serial'],
    env: { CI_LANE_REPORT: 'report.jsonl', GITHUB_RUN_ID: '9' },
    lane: 'gates',
    stdout: { write() {} },
    stderr: { write() {} },
    spawn: () => ({ status: 0 }),
    startBeside(command, options) {
      assert.equal('CI_LANE_REPORT' in options.env, false, 'the concurrent child must not inherit the report path');
      return Promise.resolve({ status: 2, output: '', started: 1_000, finished: 1_250 });
    },
    appendFile: (_file, text) => writes.push(JSON.parse(text)),
  });
  assert.equal(status, 1);
  assert.deepEqual(writes.map(({ command, status: verdict }) => [command, verdict]), [['serial', 'pass'], ['pnpm lint', 'fail']]);
  assert.equal(writes[1].ms, 250, 'measured from its own start to its own finish');
});

test('CI runs an explicitly selected Node regression only once across equivalent wrappers', () => {
  const plan = buildImpactPlan({ files: ['scripts/ci/run-playwright-ci.test.mjs'] });
  const commands = commandsForLane({ lane: 'gates', plan });
  const direct = commands.filter((command) => /(?:^| )node --test /.test(command) && command.includes('scripts/ci/run-playwright-ci.test.mjs'));
  assert.equal(direct.length, 1, commands.join('\n'));
});

test('foreground commands finish before the next starts and asynchronous failures remain red', async () => {
  const order = [];
  const status = await runCommands({
    commands: ['first', 'second'], stdout: { write() {} }, stderr: { write() {} },
    async spawn(command) {
      order.push(`start ${command}`);
      await Promise.resolve();
      order.push(`finish ${command}`);
      return { status: command === 'first' ? 2 : 0 };
    },
  });
  assert.equal(status, 1);
  assert.deepEqual(order, ['start first', 'finish first', 'start second', 'finish second']);
});

test('every Vitest sweep of the unit and perf lanes leaves the quarantined files out, and nothing else changes', () => {
  const quarantinedVitest = ['src/views/[probe]/probe.test.tsx', 'src/shared/lib/cn.test.ts'];
  const exclusions = " --exclude='src/views/\\[probe\\]/probe.test.tsx' --exclude='src/shared/lib/cn.test.ts'";
  const plans = {
    full: buildImpactPlan({ files: [], forceFull: true }),
    affected: buildImpactPlan({ files: ['src/widgets/docs-vault/ui/DocsVaultEditor.tsx'] }),
    related: withUnit(buildImpactPlan({ files: ['messages/en/library.json'] }), { affected: false, mode: 'focused' }),
    perf: buildImpactPlan({ files: ['src/shared/lib/open-vault/validation-protocol.ts'] }),
  };
  let sweeps = 0;
  for (const [name, plan] of Object.entries(plans)) {
    for (const lane of ['unit', 'perf', 'gates', 'mcp']) {
      const asked = { lane, plan, base: 'abc123', shard: '1/3', eventName: 'repository_dispatch' };
      const before = commandsForLane(asked);
      const after = commandsForLane({ ...asked, quarantinedVitest });
      assert.equal(after.length, before.length, `${name} ${lane}`);
      after.forEach((command, index) => {
        const sweep = ['unit', 'perf'].includes(lane) && /^(node scripts\/ci\/failed-once\.mjs )?(pnpm (exec vitest (run|related)|test:perf)|node scripts\/ci\/vitest-related-changed\.mjs)\b/.test(before[index]);
        if (sweep) sweeps++;
        assert.equal(command, sweep ? `${before[index]}${exclusions}` : before[index], `${name} ${lane}: ${command}`);
      });
    }
  }
  assert.ok(sweeps >= 5, `the plans reached ${sweeps} Vitest sweeps`);
});

test('every machine of a change hands its tests the same loads of all the machines', async () => {
  const plan = buildImpactPlan({ forceFull: true });
  const given = [];
  for (const shard of ['1/2', '2/2']) {
    await runCiLane({ argv: ['--lane=change', `--shard=${shard}`], env: { CI_IMPACT_PLAN: encodeLanePlan(plan) }, machine: ({ env }) => { given.push(env.ATLAS_SHARD_LOADS); return 0; } });
  }
  assert.equal(given[0], given[1]);
  assert.deepEqual(JSON.parse(given[0]).loads, commandLoads(plan, 2));
});
