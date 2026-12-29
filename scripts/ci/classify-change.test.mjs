import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import '../lib/test-git/own-git-config.mjs';
import { suggestFocusedChecks, testConfigFiles } from '../lib/ci/focused-check-suggestions.mjs';
import { CATALOGUE_CHECK_COMMAND, RUST_LINT_COMMAND, RUST_PLAN_RULES_COMMAND, WINDOWS_RUST_LINT_COMMAND, isRustCrateTestCommand } from '../lib/check-rules/desktop.mjs';
import { commandsForLane, shardLoads } from './run-ci-lane.mjs';
import { assignShards, startingLoads } from './vitest-shard-sequencer.mjs';
import { readDurations } from './vitest-weights.mjs';
import { suiteImportingAScript } from '../lib/import-graph/suite-importing-a-script.mjs';
import { readTestReach, SITE_DATA_MODULE } from '../lib/import-graph/test-reach.mjs';
import { JOB_OF_OUTPUT } from './rust-impact.mjs';
import {
  browserBuildFiles,
  buildImpactPlan,
  COMMAND_SECONDS,
  commandLoads,
  withoutSubsetsOfWholeFiles,
  decide,
  decodePlan,
  encodeLanePlan,
  encodePlan,
  FULL_LANE_COMMANDS,
  NATIVE_TOOLCHAIN_COMMANDS,
  PROGRAM_SIZE_COMMAND,
  isRelatedSweep,
  lanesOn,
  machinesFor,
  commandLane,
  packageScriptChange,
  PACKAGE_SCRIPT_CHECKS,
  reuseTreeVerdict,
  usesCargo,
  withMovedTests,
  validatePlan,
} from './classify-change.mjs';

/** A product file a case plans. A path that is gone shows how an unknown path is planned, not a screen. */
const real = (path) => {
  assert.ok(existsSync(path), `${path} is gone: plan a file that exists`);
  return path;
};

test('scheduled runs and missing comparisons run every exhaustive lane', () => {
  for (const input of [
    { base: 'same', head: 'same', files: [], eventName: 'pull_request' },
    { base: null, head: 'head', files: [], eventName: 'pull_request' },
    { base: 'base', head: 'head', files: [], eventName: 'schedule' },
  ]) {
    const plan = decide(input);
    assert.equal(plan.full, true);
    assert.equal(plan.lanes.unit.mode, 'full');
    assert.equal(plan.lanes.perf.mode, 'full');
    assert.equal(plan.lanes.mcp.mode, 'full');
    assert.equal(plan.lanes.e2e.mode, 'full');
    assert.equal(plan.lanes.e2e.staticExport, true);
    assert.equal(plan.lanes.e2e.webSurface, true);
  }
});

test('every change but regenerated output runs every contract test once, split over the shards, in CI and in checks:changed', () => {
  const changes = [
    // This catalogue reached 60 of 245 contracts, and not the one that reads its typography.
    { files: ['messages/ja/changeBriefing.json'] },
    { files: ['README.md'] },
    { files: ['app/globals.css'] },
    { files: ['src/shared/lib/cn.ts'] },
    { files: ['src/shared/lib/cn.test.ts'] },
    { files: ['tests/contract/typography/locale-typography.contract.test.ts'] },
    { files: ['src-tauri/crates/vault-index/src/lib.rs'] },
    { files: ['.github/workflows/e2e.yml'] },
    { files: ['package.json'], packageScripts: { changed: ['test:ci:impact'] } },
    { deletedFiles: ['tests/contract/obsolete.contract.test.ts'] },
  ];
  for (const change of changes) {
    const name = JSON.stringify(change);
    const plan = buildImpactPlan(change);
    for (const shard of ['1/3', '2/3', '3/3']) {
      const naming = commandsForLane({ lane: 'unit', plan, base: 'a'.repeat(40), shard }).filter((command) => command.replaceAll("--exclude='tests/contract/**'", '').includes('tests/contract'));
      const whole = plan.full ? 0 : 1;
      assert.equal(naming.length, whole, `${name} ${shard}: ${naming.join(' | ')}`);
      for (const command of naming) assert.match(command, new RegExp(`^pnpm exec vitest run tests/contract --project=.* --shard=${shard}$`));
    }
    for (const lane of ['gates', 'mcp']) assert.ok(!plan.lanes[lane].commands.some((command) => command.includes('vitest') && command.includes('tests/contract')), `${name} ${lane}`);
    const local = suggestFocusedChecks(change.files ?? [], { deletedPaths: change.deletedFiles }).commands.map((row) => row.command);
    assert.equal(local.filter((command) => command === 'pnpm test:contracts').length, 1, name);
    assert.ok(!local.some((command) => command.startsWith('pnpm') && command.replaceAll("--exclude='tests/contract/**'", '').includes('vitest run tests/contract')), `${name}: ${local.join(' | ')}`);
  }
  assert.equal(buildImpactPlan({ files: ['public/docs-vault/docs/README.md'] }).lanes.unit.mode, 'skip');
});

test('prose-only PRs run the contracts and the few suites that read them beside their documentation gates', () => {
  const plan = buildImpactPlan({ files: ['README.md'] });

  assert.equal(plan.full, false);
  assert.ok(plan.lanes.unit.extraCommands.every((command) => isRelatedSweep(command) && !command.includes('README.md')), 'only the readers are named: no import leads to prose');
  assert.equal(plan.lanes.mcp.mode, 'skip');
  assert.equal(plan.lanes.e2e.mode, 'skip');
  assert.equal(plan.lanes.e2e.staticExport, false);
  assert.equal(plan.lanes.e2e.webSurface, false);
  assert.ok(plan.lanes.gates.commands.includes('pnpm docs:links'));
});

test('app tests run affected Vitest without waking Playwright', () => {
  const plan = buildImpactPlan({ files: ['src/shared/lib/cn.test.ts'] });

  assert.equal(plan.lanes.unit.mode, 'affected');
  assert.equal(plan.lanes.unit.affected, true);
  assert.equal(plan.lanes.e2e.mode, 'skip');
});

test('the sharded affected run finds what imports a changed file, and only the files that read it are named beside it', () => {
  const plan = buildImpactPlan({ files: ['src/shared/ui/control-class.ts'] });

  assert.equal(plan.lanes.unit.affected, true);
  const [sweep, ...rest] = plan.lanes.unit.extraCommands;
  assert.deepEqual(rest, []);
  assert.ok(isRelatedSweep(sweep) && sweep.includes('src/shared/lib/open-vault/no-name-matching.contract.test.ts'), sweep);
  assert.ok(!sweep.includes('src/shared/ui/control-class.ts'), sweep);
});

test('code outside app and src runs every suite its importers reach', () => {
  assert.equal(buildImpactPlan({ files: [real('scripts/lib/records/record-ledgers.mjs')] }).lanes.unit.affected, true, 'a src suite imports this script module');
  assert.equal(buildImpactPlan({ files: [real('examples/external-judgment/probe.mjs')] }).lanes.unit.affected, false, 'no src suite imports or reads it');
});

test('a message part runs the suites importing the composed catalogue as a related sweep', () => {
  const unit = buildImpactPlan({ files: ['messages/en/library.json'] }).lanes.unit;
  assert.ok(unit.extraCommands.some((command) => isRelatedSweep(command) && command.includes(' messages/en.json ')));
});

test('a part whose words alone changed is planned, counted and run with the tests that read its namespace', () => {
  const part = 'messages/en/automations.json';
  const known = { editedParts: [part], sameProgram: [] };
  const [wide, narrow] = [undefined, known].map((told) => buildImpactPlan({ files: [part], known: told }));
  const [sweep, ...rest] = narrow.lanes.unit.extraCommands.filter(isRelatedSweep);
  assert.deepEqual(rest, []);
  const reach = readTestReach().forChange(known);
  const chosen = reach.testsReaching([part]).unit;
  const handed = reach.unseenSources([part]).filter((each) => !testConfigFiles().has(each));
  const words = sweep.split(' ');
  assert.ok(!words.includes('messages/en.json') && handed.every((each) => words.includes(each)), sweep);
  const all = readTestReach().testsReaching([part]).unit;
  assert.ok(chosen.length > 0 && chosen.length < all.length / 2, `${chosen.length} of ${all.length}`);
  const [before, after] = [wide, narrow].map((plan) => decodePlan(encodeLanePlan(plan)));
  assert.ok(after.testWeight < before.testWeight, 'the machines are counted for the tests that run');
  assert.equal(after.known, undefined, 'a lane is handed the commands, not what they were made from');
});

test('a manifest edit that leaves the program alone plans none of the tests that ask it', () => {
  const file = 'src-tauri/Cargo.toml';
  const sources = (known) => buildImpactPlan({ files: [file], known }).lanes.unit.extraCommands.filter(isRelatedSweep).join(' ').split(' ');
  assert.ok(sources().includes(SITE_DATA_MODULE));
  assert.ok(!sources({ editedParts: [], sameProgram: [file] }).some((word) => word.startsWith('scripts/')));
});

test('a deleted file still imported somewhere runs the suites that import it by name', () => {
  const { script, suite } = suiteImportingAScript();
  const unit = buildImpactPlan({ files: [], deletedFiles: [script] }).lanes.unit;
  assert.ok(unit.extraCommands.some((command) => command.split(' ').includes(suite)), `${suite} imports ${script}`);
});

test('a filesystem-scanned UI file runs affected units and mapped e2e only', () => {
  const plan = buildImpactPlan({
    files: ['src/widgets/docs-vault/ui/DocsVaultEditor.tsx'],
  });

  assert.equal(plan.lanes.unit.mode, 'affected');
  assert.equal(plan.lanes.unit.knip, false, 'the whole-graph analyzer runs after the merge');
  assert.equal(plan.lanes.mcp.mode, 'skip');
  assert.equal(plan.lanes.e2e.mode, 'targeted');
  assert.deepEqual(plan.lanes.e2e.specs, [
    'tests/e2e/design-audits/document-scroll-lock.spec.ts',
    'tests/e2e/library/docs/docs-deeplink.spec.ts',
  ]);
});

test('an unmapped rendered dependency fails closed to the smoke suite', () => {
  const file = real('src/views/app-only/ui/AppOnlyPage.tsx');
  const plan = buildImpactPlan({ files: [file] });

  assert.equal(plan.lanes.e2e.mode, 'smoke');
  assert.deepEqual(plan.lanes.e2e.unmappedPaths, [file]);
});

test("a change of Moru, a page's dock or its conversation runs the specs that open one, beside the smoke set", () => {
  const specs = ['agents/moru-on-the-map', 'agents/permission-card-in-view', 'agents/permission-decision-paint', 'agents/chat-wiki-rows', 'library/compile/writing-list']
    .map((name) => real(`tests/e2e/${name}.spec.ts`));
  for (const file of [
    'src/features/moru/ui/Moru.tsx', 'src/features/agent-undo/ui/ChangedThisConversation.tsx', 'src/app/talk/page-talk/screen-places.ts',
    'src/shared/ui/agent-dock/chat-composer-card.ts', 'src/widgets/agent-talk-panel/ui/AgentDockFrame.tsx', 'src/views/library/ui/LibraryPage.tsx',
    'src/views/library/ui/agent/LibraryAgentDock.tsx', 'tests/e2e/library-work-harness.ts', 'tests/e2e/agents/wiki-turn.ts',
  ]) {
    const { e2e } = buildImpactPlan({ files: [real(file)] }).lanes;
    assert.deepEqual([e2e.mode, specs.filter((spec) => !e2e.specs.includes(spec))], ['smoke', []], file);
  }
});

test('unmapped pure TypeScript runs its affected units and the merge smoke set', () => {
  const plan = buildImpactPlan({ files: ['src/shared/lib/cn.ts'] });
  assert.equal(plan.lanes.unit.mode, 'affected');
  assert.equal(plan.lanes.e2e.mode, 'smoke');
});

test('MCP is skipped when untouched and focused on the launcher tests when the launcher is touched', () => {
  assert.equal(
    buildImpactPlan({ files: ['src/shared/lib/cn.test.ts'] }).lanes.mcp.mode,
    'skip',
  );

  const plan = buildImpactPlan({ files: ['mcp/src/index.js'] });
  assert.equal(plan.lanes.mcp.mode, 'focused');
  assert.deepEqual(plan.lanes.mcp.commands, ['pnpm test:mcp:unit']);

  const goldens = buildImpactPlan({ files: ['tests/differential/goldens/graph/graph-refuses-identity-uid-duplicate.json.gz'] });
  assert.equal(goldens.lanes.mcp.mode, 'focused');
  assert.ok(goldens.lanes.mcp.commands.some((command) => command.endsWith('pnpm mcp:differential')));
});

/** The workspace crates `crate` links, read from each `[dependencies]` table, itself included. */
function linkedCrates(crate, seen = new Set()) {
  if (seen.has(crate)) return seen;
  seen.add(crate);
  const manifest = readFileSync(`src-tauri/crates/${crate}/Cargo.toml`, 'utf8');
  const table = /^\[dependencies\]\n([\s\S]*?)(?=^\[|(?![\s\S]))/m.exec(manifest)?.[1] ?? '';
  for (const match of table.matchAll(/path\s*=\s*"\.\.\/([^"]+)"/g)) linkedCrates(match[1], seen);
  return seen;
}

test('the goldens comparison runs before merge when the Rust MCP program or what it links changes', () => {
  const crates = [...linkedCrates('mcp-server')];
  assert.ok(crates.length > 10, `mcp-server links only ${crates.join(', ')}; the manifest reader is stale`);
  const files = [
    ...crates.map((crate) => `src-tauri/crates/${crate}/src/lib.rs`),
    'src-tauri/crates/mcp-server/src/main.rs',
    'src-tauri/crates/mcp-server/surface/instructions.txt',
    'src-tauri/crates/vault-document/Cargo.toml',
    'src-tauri/Cargo.toml',
    'src-tauri/Cargo.lock',
  ];
  const unplanned = files.filter((file) =>
    !buildImpactPlan({ files: [file] }).lanes.mcp.commands.some((command) => command.endsWith('pnpm mcp:differential')));
  assert.deepEqual(unplanned, [], 'a change to the program the goldens judge must run the comparison in the MCP lane');
});

test('only an exhaustive run builds the release program to measure its size', () => {
  const planned = (options) => Object.values(buildImpactPlan(options).lanes).flatMap((lane) => lane.commands ?? []).filter((command) => command === PROGRAM_SIZE_COMMAND);
  assert.deepEqual(planned({ forceFull: true }), [PROGRAM_SIZE_COMMAND]);
  for (const file of ['src-tauri/Cargo.lock', 'src-tauri/crates/mcp-server/src/main.rs', 'scripts/ci/classify-change.mjs', 'package.json']) {
    assert.deepEqual(planned({ files: [file] }), [], file);
  }
  assert.equal(commandLane(PROGRAM_SIZE_COMMAND), 'exhaustive');
});

test('a command that starts cargo says so, and only such a one', () => {
  const full = buildImpactPlan({ forceFull: true }).lanes;
  assert.equal(usesCargo(full.gates.commands), true);
  assert.equal(usesCargo(full.mcp.commands), true, 'a full run builds the release program to measure it');
  const goldens = buildImpactPlan({ files: ['src-tauri/crates/mcp-server/src/main.rs'] }).lanes.mcp.commands;
  assert.ok(goldens.some((command) => command.endsWith('pnpm mcp:differential')));
  assert.equal(usesCargo(goldens), false, 'the plan job hands the machine the program the goldens judge');
  assert.equal(usesCargo(['pnpm notice:check']), true, 'cargo metadata needs the toolchain');
  assert.equal(usesCargo(FULL_LANE_COMMANDS.unit), false);
  assert.equal(usesCargo(buildImpactPlan({ files: ['docs/DEVELOPMENT-CHECKS.md'] }).lanes.gates.commands), false);
});

test('a small change takes one machine, and a larger one no machine that saves too little of the wait', () => {
  const machines = (options) => machinesFor(buildImpactPlan(options));
  assert.deepEqual(machines({ files: ['docs/DEVELOPMENT-CHECKS.md'] }), [{ part: '1/1', rust: false }]);
  const whole = machines({ forceFull: true });
  assert.ok(whole.length > 1, 'the whole suite is several machines of work; an empty weights file plans one');
  assert.deepEqual(whole.map(({ part }) => part), whole.map((_, at) => `${at + 1}/${whole.length}`));
  assert.ok(machines({ files: ['src-tauri/crates/map-layout/src/fit.rs'] }).length <= whole.length);
  assert.deepEqual(whole.map(({ rust }) => rust), whole.map((_, at) => at < 2), 'the gates and the size of the release program start cargo, the tests do not');
  const gatesAlone = buildImpactPlan({ forceFull: true });
  Object.assign(gatesAlone.lanes, { gates: { ...gatesAlone.lanes.gates, commands: [...gatesAlone.lanes.gates.commands, ...gatesAlone.lanes.gates.commands] }, unit: { ...gatesAlone.lanes.unit, mode: 'skip' }, mcp: { ...gatesAlone.lanes.mcp, commands: [] }, perf: { ...gatesAlone.lanes.perf, mode: 'skip' } });
  assert.equal(machinesFor(gatesAlone).length, 1, 'a second machine does not shorten a lane that cannot be shared');
  // One test file, with a Rust build beside the contracts: 3.6 minutes of work, which a second machine would halve.
  assert.equal(machines({ files: [real('src-tauri/crates/agent-undo/src/tests.rs')] }).length, 1);
});

test('the commands of a plan count as work: every gate beside a few tests is more than one machine', () => {
  const planner = buildImpactPlan({ files: ['scripts/ci/classify-change.mjs'] });
  const [gates, mcp] = commandLoads(planner, 2);
  assert.ok(gates > mcp && mcp > 0, `${gates} and ${mcp}`);
  assert.equal(machinesFor(planner).length, 2);
  assert.deepEqual(commandLoads(planner, 1), [gates + mcp], 'one machine carries every lane');
});

test('every weighed command is one the lanes still run', () => {
  const { gates, mcp } = buildImpactPlan({ forceFull: true }).lanes;
  const planned = new Set([...gates.commands, ...mcp.commands, 'pnpm knip', 'pnpm test:perf']);
  assert.deepEqual(Object.keys(COMMAND_SECONDS).filter((command) => !planned.has(command)), []);
});

test('one to six machines given the encoded plan agree on the split, and run each test file of the suite once', () => {
  const plan = buildImpactPlan({ forceFull: true });
  const weights = readDurations();
  const files = Object.entries(weights).map(([key, seconds]) => ({ key, seconds }));
  for (let count = 1; count <= 6; count++) {
    // Each machine decodes the plan, lists the files in its own order and keeps its own part.
    const parts = Array.from({ length: count }, (_, at) => {
      const seen = at % 2 ? [...files].reverse() : files;
      const given = shardLoads(decodePlan(encodeLanePlan(plan)), `${at + 1}/${count}`);
      return assignShards(seen, count, startingLoads(seen, given))[at];
    });
    assert.deepEqual(parts.flat().sort(), Object.keys(weights).sort(), `${count} machines`);
    assert.ok(parts.every((keys) => keys.length > 0), `a machine of ${count} has no test, which Vitest fails`);
    const loads = commandLoads(plan, count);
    const work = loads.map((load, at) => load + parts[at].reduce((sum, key) => sum + weights[key], 0));
    const even = Math.max(work.reduce((sum, each) => sum + each, 0) / count, ...loads);
    assert.ok(Math.max(...work) <= even * 1.05, `${count} machines carry ${work.map(Math.round)}`);
  }
});

test('a file the Vitest configuration is loaded from is weighed as the whole suite, which Vitest runs for it', () => {
  const weight = (plan) => decodePlan(encodeLanePlan(plan)).testWeight;
  const whole = weight(buildImpactPlan({ forceFull: true }));
  for (const file of ['scripts/lib/heavy-slots.mjs', 'scripts/lib/frontmatter-codec.mjs', 'scripts/ci/vitest-shard-sequencer.mjs', 'scripts/vite/atlas-index-html.ts', 'src/i18n/routing.ts', 'src/i18n/locales.ts', 'vite.config.ts', 'vitest.config.ts']) {
    assert.equal(weight(buildImpactPlan({ files: [file] })), whole, file);
    assert.notEqual(buildImpactPlan({ files: [file] }).lanes.unit.mode, 'focused', `${file} plans no unit test`);
  }
  // Named in a string the configuration holds, not imported by it.
  for (const file of ['src/app/route-tree.gen.ts', 'scripts/data/vitest-file-durations.json']) assert.equal(testConfigFiles().has(file), false, file);
  assert.ok(weight(buildImpactPlan({ files: ['src/app/route-tree.gen.ts'] })) < whole / 2);
});

test('the Vite configuration, whose transform every test uses, runs every unit test', () => {
  const { unit, gates } = buildImpactPlan({ files: ['vite.config.ts'] }).lanes;
  assert.equal(unit.mode, 'full');
  assert.notDeepEqual(gates.commands, FULL_LANE_COMMANDS.gates, 'it does not run every gate');
});

test('every lane runs whole over the machines, whatever their number', () => {
  for (const count of [1, 2, 3, 5]) {
    const lanes = Array.from({ length: count }, (_, at) => lanesOn(at + 1, count));
    assert.ok(lanes.every((each) => each.includes('unit')), `${count}`);
    for (const lane of ['gates', 'mcp', 'perf']) assert.equal(lanes.flat().filter((each) => each === lane).length, 1, `${lane} of ${count}`);
  }
});

test('a focused MCP wrapper is dropped only when another planned script runs its whole file', () => {
  const scripts = {
    'test:mcp:dogfood': 'node --test scripts/dogfood/dogfood-mcp-walk.test.mjs',
    'test:mcp:part': 'node scripts/ci/run-focused-node-test.mjs --test-name-pattern "part" scripts/dogfood/dogfood-mcp-walk.test.mjs',
    'test:mcp:rpc': 'node scripts/ci/run-focused-node-test.mjs --test-name-pattern "lifecycle" scripts/lib/mcp-test-rpc.test.mjs',
  };
  const planned = ['pnpm test:mcp:part', 'pnpm test:mcp:rpc', 'pnpm docs:surface:check'];
  assert.deepEqual(withoutSubsetsOfWholeFiles(planned, scripts), planned);
  assert.deepEqual(
    withoutSubsetsOfWholeFiles(['pnpm test:mcp:dogfood', ...planned], scripts),
    ['pnpm test:mcp:dogfood', 'pnpm test:mcp:rpc', 'pnpm docs:surface:check'],
  );
});

test('MCP dependency changes promote only the MCP boundary to its exhaustive lane', () => {
  const plan = buildImpactPlan({ files: ['mcp/package.json'] });

  assert.equal(plan.full, false);
  assert.equal(plan.lanes.mcp.mode, 'full');
  assert.deepEqual(plan.lanes.mcp.commands, FULL_LANE_COMMANDS.mcp);
  assert.notEqual(plan.lanes.e2e.mode, 'full');
});

test('direct Playwright spec edits run that spec, including post-merge instruments', () => {
  for (const spec of ['tests/e2e/map/camera/camera-transition.spec.ts', 'tests/e2e/gray-area/gray-area.spec.ts']) {
    const focused = suggestFocusedChecks([spec]).commands.map((row) => row.command);
    assert.ok(focused.includes(`pnpm exec playwright test ${spec}`));
    const plan = buildImpactPlan({ files: [spec] });
    assert.equal(plan.lanes.e2e.mode, 'targeted', spec);
    assert.deepEqual(plan.lanes.e2e.specs, [spec]);
    const commands = commandsForLane({ lane: 'e2e', plan, prebuilt: true });
    assert.equal(commands.length, 1);
    assert.ok(commands[0].startsWith('PLAYWRIGHT_STATIC=1 node scripts/ci/run-playwright-ci.mjs '), commands[0]);
    assert.ok(commands[0].includes(` --only=${spec.replace('tests/e2e/', '')}`), commands[0]);
  }
});

test('unsafe spec paths never become browser command arguments', () => {
  for (const path of [
    '/tests/e2e/outside.spec.ts',
    'tests/e2e/../outside.spec.ts',
    'tests/e2e/gray-area/./gray-area.spec.ts',
    'tests/e2e/gray-area//gray-area.spec.ts',
    'tests/e2e/gray area/gray-area.spec.ts',
    'tests/e2e/gray-area/;echo-injected.spec.ts',
  ]) {
    const plan = buildImpactPlan({ files: [path] });
    assert.ok(['smoke', 'full'].includes(plan.lanes.e2e.mode), path);
    assert.deepEqual(plan.lanes.e2e.specs, [], path);
    for (const command of commandsForLane({ lane: 'e2e', plan, prebuilt: true })) {
      assert.ok(!command.includes(path), command);
    }
  }
});

test('Playwright helpers and configuration run the merge smoke set and both surfaces, not the full suite', () => {
  for (const path of ['tests/e2e/settle.ts', 'playwright.config.ts']) {
    const plan = buildImpactPlan({ files: [path] });
    assert.equal(plan.lanes.e2e.mode, 'smoke');
    assert.deepEqual(plan.lanes.e2e.unmappedPaths, [path]);
    assert.equal(plan.lanes.e2e.staticExport, true);
    assert.equal(plan.lanes.e2e.webSurface, true);
  }
});

test('dedicated static and web jobs own their exact specs without suite duplication', () => {
  const staticPlan = buildImpactPlan({
    files: ['src/features/ontology-change-review/ui/OntologyChangeReview.tsx'],
  });
  assert.equal(staticPlan.lanes.e2e.staticExport, true);
  // The source change still runs the merge smoke set on the shards, never the delegated spec.
  assert.equal(staticPlan.lanes.e2e.mode, 'smoke');
  assert.deepEqual(staticPlan.lanes.e2e.specs, []);
  for (const command of commandsForLane({ lane: 'e2e', plan: staticPlan, shard: '1/8', prebuilt: true })) {
    assert.doesNotMatch(command, /contextual-meaning-editor/);
  }

  const webPlan = buildImpactPlan({ files: ['src-tauri/src/lib.rs'] });
  assert.equal(webPlan.lanes.e2e.webSurface, true);
  assert.equal(webPlan.lanes.e2e.mode, 'skip');
});

/*
 * A Tauri sync command that panics takes the app down, so the Rust lint (clippy with unwrap, slice
 * indexing and panic as findings, plus rustfmt) must run whenever Rust changes. Only the Windows
 * beta job has a Tauri toolchain, so the planner must name the command for the change yet keep it
 * out of every Linux lane, and that workflow must run the same commands on the same paths.
 */
test('the Rust lint is suggested for Rust changes, left out of every Linux lane, and run by the Windows beta job', () => {
  const changes = [
    'src-tauri/crates/vault-screens/src/open_vault/edit.rs',
    'src-tauri/crates/granted-vault/src/write.rs',
    'src-tauri/crates/vault-index/src/lib.rs',
    'src-tauri/Cargo.toml',
    'src-tauri/clippy.toml',
  ];
  for (const path of changes) {
    const named = suggestFocusedChecks([path]).commands.map((row) => row.command);
    assert.ok(named.includes(RUST_LINT_COMMAND), `${path} must name the Rust lint`);
    assert.ok(named.includes(RUST_PLAN_RULES_COMMAND), `${path} must name the Rust planner's rules`);
    const plan = buildImpactPlan({ files: [path] });
    for (const lane of ['gates', 'unit', 'mcp']) {
      for (const command of commandsForLane({ lane, plan, base: 'abc123', platform: 'linux' })) {
        assert.notEqual(command, RUST_LINT_COMMAND, `${path} would run the Rust lint on the ${lane} lane`);
        assert.notEqual(command, WINDOWS_RUST_LINT_COMMAND, `${path} would run the Windows Rust lint on the ${lane} lane`);
        assert.notEqual(command, RUST_PLAN_RULES_COMMAND, `${path} would run the Rust planner's rules on the ${lane} lane`);
        assert.ok(!isRustCrateTestCommand(command), `${path} would run a crate's tests on the ${lane} lane`);
      }
    }
  }
  assert.deepEqual(NATIVE_TOOLCHAIN_COMMANDS, [RUST_LINT_COMMAND, WINDOWS_RUST_LINT_COMMAND, RUST_PLAN_RULES_COMMAND, CATALOGUE_CHECK_COMMAND]);
  assert.ok(
    !suggestFocusedChecks(['src/features/ontology-change-review/ui/OntologyChangeReview.tsx']).commands.some(
      (row) => row.command === RUST_LINT_COMMAND,
    ),
    'a web change does not ask for the Rust lint',
  );

  const workflow = readFileSync(new URL('../../.github/workflows/windows-beta-check.yml', import.meta.url), 'utf8');
  const [clippy, ...formats] = RUST_LINT_COMMAND.split(' && ');
  const job = (name) => {
    const start = workflow.indexOf(`\n  ${name}:\n`);
    assert.ok(start > -1, `windows-beta-check.yml has no ${name} job`);
    const next = workflow.slice(start + 1).search(/\n  [A-Za-z][\w-]*:\n/);
    return next === -1 ? workflow.slice(start) : workflow.slice(start, start + 1 + next);
  };
  // Windows compiles the `windows` and `not(unix)` code, macOS the `unix` and macOS-only code. macOS
  // lints the whole workspace; Windows lints the crates whose code branches on the OS.
  const windowsClippy = clippy.replace(' --workspace ', ' --locked $(node scripts/ci/rust-test-crates.mjs --set=platform) ');
  // Windows lints with an empty stand-in for the sidecar, which clippy never runs.
  for (const [name, command] of [['lint-rust-windows', windowsClippy], ['check-rust-macos', clippy]]) {
    assert.ok(job(name).includes(`run: ${command}`), `${name} must run: ${command}`);
    assert.match(job(name), /components: clippy/);
    const sidecarAt = job(name).search(/run: (?:pnpm mcp:build-binary|node scripts\/packaging\/build-mcp-binary\.mjs|mkdir -p src-tauri\/binaries && touch src-tauri\/binaries\/ontology-atlas-mcp-)/);
    assert.ok(sidecarAt > -1 && sidecarAt < job(name).indexOf(`run: ${command}`), `${name} places the sidecar before the first cargo call`);
  }
  assert.match(job('check-rust-macos'), /runs-on: macos-15/);
  // The planner's own rules run on every run of the workflow, never only when a job is planned: under
  // a condition, a crate read that starts no run first failed at a release.
  const planRules = job('plan').indexOf(`run: ${RUST_PLAN_RULES_COMMAND}`);
  assert.ok(planRules > -1, `plan must run: ${RUST_PLAN_RULES_COMMAND}`);
  const planRulesStep = job('plan').slice(job('plan').lastIndexOf('\n      - name:', planRules), planRules);
  assert.doesNotMatch(planRulesStep, /\n {8}if:/, "the planner's rules run without a condition");
  // Rustfmt is the same on every OS: it runs once, early and on its own, and a reused run must have passed it.
  assert.equal(formats.length, 2);
  for (const format of formats) assert.ok(job('format-rust').includes(`run: ${format}\n`), '[R-LINT-4] rustfmt runs in format-rust, with no configuration of its own');
  assert.match(job('format-rust'), /components: rustfmt/);
  assert.match(job('format-rust'), /runs-on: ubuntu-latest/);
  assert.doesNotMatch(job('format-rust'), /\n {4}needs:/, 'format-rust waits for no other job');
  const formatName = /\n {4}name: (.+)\n/.exec(job('format-rust'))?.[1];
  assert.ok(!Object.values(JOB_OF_OUTPUT).includes(formatName), 'a reused run may skip rustfmt');
  for (const trigger of ['src-tauri/**', 'rust-toolchain.toml', '.github/workflows/build-release-files.yml', '.github/workflows/build-release-files-macos.yml']) {
    assert.equal(workflow.split(`- "${trigger}"`).length - 1, 1, `a pull request triggers on ${trigger}`);
  }

  // One toolchain everywhere: the file, the lint jobs and the release jobs agree, and none floats.
  const channel = /^channel = "([^"]+)"$/m.exec(readFileSync(new URL('../../rust-toolchain.toml', import.meta.url), 'utf8'))?.[1];
  assert.match(channel ?? '', /^\d+\.\d+\.\d+$/, 'rust-toolchain.toml pins an exact version');
  for (const file of ['build-release-files.yml', 'build-release-files-macos.yml', 'windows-beta-check.yml']) {
    const text = readFileSync(new URL(`../../.github/workflows/${file}`, import.meta.url), 'utf8');
    const pins = [...text.matchAll(/^ +toolchain: (\S+)$/gm)].map((match) => match[1]);
    assert.ok(pins.length > 0, `${file} sets up Rust`);
    assert.deepEqual([...new Set(pins)], [channel], `${file} must use the toolchain ${channel}`);
  }
});

test('generated documentation bundles do not masquerade as runtime changes', () => {
  const plan = buildImpactPlan({
    files: [
      'public/docs-vault/FEATURES.md',
      'src/entities/docs-vault/data/content.json',
    ],
  });

  assert.equal(plan.lanes.unit.mode, 'skip');
  assert.equal(plan.lanes.e2e.mode, 'skip');
});

test('an unknown path fails closed to exhaustive verification', () => {
  for (const [path, browser] of [['new-runtime/entry.wasm', 'smoke']]) {
    const plan = buildImpactPlan({ files: [path] });
    assert.equal(plan.full, true);
    assert.equal(plan.lanes.unit.mode, 'full');
    assert.equal(plan.lanes.mcp.mode, 'full');
    assert.equal(plan.lanes.e2e.mode, browser, path);
    assert.equal(plan.lanes.e2e.staticExport, true);
    assert.equal(plan.lanes.e2e.webSurface, true);
  }
});

test('a planner change runs every gate, MCP check and browser spec, and only the unit suites that reach it', () => {
  for (const path of ['scripts/ci/run-ci-lane.mjs', 'scripts/ci/merge-smoke-specs.mjs', 'scripts/ci/classify-change.mjs', '.github/workflows/checks.yml', '.github/actions/setup-playwright/action.yml']) {
    const { lanes, reason } = buildImpactPlan({ files: [path] });
    assert.match(reason, /CI impact authority changed/, path);
    assert.deepEqual(lanes.gates.commands, FULL_LANE_COMMANDS.gates, path);
    for (const lane of ['mcp', 'e2e']) assert.equal(lanes[lane].mode, 'full', `${path}: ${lane}`);
    assert.notEqual(lanes.unit.mode, 'full', path);
  }
});

test('a changed message part never names a file of the Vitest configuration, which would run every test', () => {
  const sweeps = (files) => buildImpactPlan({ files }).lanes.unit.extraCommands.filter(isRelatedSweep);
  const configuration = testConfigFiles();
  const readers = readTestReach().unseenSources(['messages/en/common.json']).filter((path) => configuration.has(path));
  assert.ok(readers.length > 0, 'no configuration file reads the messages any more, so this guards nothing');
  const [sweep] = sweeps(['messages/en/common.json']);
  assert.deepEqual(sweep.split(' ').filter((path) => configuration.has(path)), []);
  for (const suite of readTestReach().testsReaching(readers).unit) assert.ok(sweep.includes(suite), `${suite} reads the messages through it`);
});

test('a test moved into or out of the list of those that need a DOM joins the one sweep of its change', () => {
  const plan = buildImpactPlan({ files: ['scripts/data/vitest-dom-files.json', 'src/shared/lib/cn.test.ts'] });
  const commands = commandsForLane({ lane: 'unit', plan: withMovedTests(plan, ['src/shared/lib/cn.test.ts']), base: 'abc123' });
  assert.equal(commands.filter((command) => command.includes(' src/shared/lib/cn.test.ts ') && command.includes('--changed=')).length, 1, commands.join('\n'));
  const route = 'src/app/routes/$locale/probe.test.tsx';
  const quoted = commandsForLane({ lane: 'unit', plan: withMovedTests(plan, [route]), base: 'abc123' });
  assert.ok(quoted[0].includes(` '${route}' `), 'a shell would read an empty name: ' + quoted[0]);
  assert.equal(withMovedTests(plan, []), plan);
  const full = buildImpactPlan({ forceFull: true });
  assert.equal(withMovedTests(full, ['src/shared/lib/cn.test.ts']), full);
});

test('knip runs before merge only when the analyzer itself changed', () => {
  assert.equal(buildImpactPlan({ files: ['src/shared/lib/cn.ts'] }).lanes.unit.knip, false);
  assert.equal(buildImpactPlan({ files: ['scripts/quality/dead-code/scope-configs.mjs'] }).lanes.unit.knip, true);
  assert.equal(buildImpactPlan({ files: ['package.json'] }).lanes.unit.knip, true, 'a full plan keeps it');
});

test('an exhaustive plan for a 5,000-file branch reaches lanes under the 128 KiB environment cap', () => {
  const files = ['package.json', ...Array.from({ length: 5_000 }, (_, index) => `src/features/area-${index % 40}/model/rule-number-${index}.ts`)];
  const plan = buildImpactPlan({ files });
  const encoded = encodeLanePlan(plan);
  assert.ok(encoded.length < 128 * 1024, `lane plan is ${encoded.length} bytes`);
  assert.deepEqual(decodePlan(encoded).lanes, plan.lanes);
});

test('the serialized workflow plan is versioned and round-trips exactly', () => {
  const plan = buildImpactPlan({ files: ['README.md'] });
  assert.deepEqual(decodePlan(encodePlan(plan)), plan);
  assert.throws(() => decodePlan(''), /missing/);
  assert.throws(
    () =>
      decodePlan(
        encodePlan({
          ...plan,
          lanes: { ...plan.lanes, mcp: { mode: 'skip', commands: ['pnpm integration:mcp'] } },
        }),
      ),
    /MCP mode\/command mismatch/,
  );
  assert.throws(
    () =>
      decodePlan(
        encodePlan({
          ...plan,
          unknownPaths: ['future-runtime/entry.wasm'],
        }),
      ),
    /unknown paths did not fail closed/,
  );
});

test('a dependency, its lock or a patch of one runs every exhaustive lane', () => {
  for (const file of ['package.json', 'pnpm-lock.yaml', 'patches/three@0.185.1.patch', 'patches/future-package@2.0.0.patch']) {
    const plan = buildImpactPlan({ files: [file] });
    assert.deepEqual(plan.unknownPaths, [], file);
    assert.equal(plan.full, true, file);
    assert.equal(plan.lanes.gates.run, true, file);
    // A dependency can move any screen: the whole browser suite runs before merge.
    for (const lane of ['unit', 'perf', 'mcp', 'e2e']) assert.equal(plan.lanes[lane].mode, 'full', `${file}: ${lane}`);
    assert.equal(plan.lanes.e2e.staticExport, true, file);
    assert.equal(plan.lanes.e2e.webSurface, true, file);
  }
});

test('every currently tracked path belongs to a known impact namespace', () => {
  const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    .split('\0')
    .filter(Boolean);
  assert.ok(files.length > 0, 'tracked-path inventory is unexpectedly empty');
  assert.deepEqual(buildImpactPlan({ files }).unknownPaths, []);
});

test('the external judgment example is inventoried and runs its offline contract', () => {
  const files = execFileSync('git', ['ls-files', 'examples/external-judgment'], { encoding: 'utf8' })
    .trim().split('\n').filter(Boolean);
  assert.ok(files.length >= 2, 'the example inventory must contain its source and test');
  assert.ok(files.includes('examples/external-judgment/probe.mjs'));
  assert.ok(files.includes('examples/external-judgment/probe.test.mjs'));
  for (const path of files) {
    const plan = buildImpactPlan({ files: [path] });
    assert.deepEqual(plan.unknownPaths, []);
    assert.ok(plan.lanes.gates.commands.includes('pnpm test:guide-examples'), path);
  }
});

test('token, toc, and package gates reach the PRs that touch their inputs', () => {
  const tokens = buildImpactPlan({ files: ['app/globals.css'] });
  assert.ok(tokens.lanes.gates.commands.includes('pnpm check:tokens'));
  // The stylesheet lives in app/styles parts that app/globals.css imports; a
  // part-only change must plan the same token gate and styling sweep.
  const part = buildImpactPlan({ files: ['app/styles/tokens.css'] });
  assert.ok(part.lanes.gates.commands.includes('pnpm check:tokens'));
  // A token sets contrast and widths, so its change also runs the contrast and width measurements.
  assert.deepEqual(part.lanes.e2e.specs, [
    'tests/e2e/design-audits/focus-ring-contrast.spec.ts',
    'tests/e2e/design-audits/hover-contrast.spec.ts',
    'tests/e2e/design-audits/overflow-sweep.spec.ts',
    'tests/e2e/design-audits/responsive-overflow-audit.spec.ts',
    'tests/e2e/site/website-page-fit.spec.ts',
  ]);
  assert.equal(part.lanes.e2e.webSurface, true);

  const toc = buildImpactPlan({ files: ['docs/DESIGN-SYSTEM.md'] });
  assert.ok(toc.lanes.gates.commands.includes('pnpm design:toc:check'));
});

test('per-file lint carries the warning ratchet', () => {
  const plan = buildImpactPlan({ files: ['src/shared/lib/cn.ts'] });
  const lint = plan.lanes.gates.commands.find((command) => command.includes('exec eslint'));
  assert.ok(lint, 'changed source must plan a lint command');
  assert.match(lint, /--max-warnings 0/, '[R-LINT-4] the lint lane allows no warning');
});

test('every non-test source file reaches the browser; its own tests do not', () => {
  for (const file of [
    'src/widgets/ontology-map/ui/input/topology-pointer-handlers.ts',
    // A model module can break first run or sending as surely as a component.
    'src/entities/vault-session/model/local-vault/vault-starter.ts',
    'src/widgets/agent-talk-panel/model/use-vault-agent-runtime.ts',
    // No spec is mapped to it and the browser build does not import it: only this rule reaches it.
    'src/app/routes/-site/OrganizationOnly.tsx',
  ]) {
    assert.ok(['smoke', 'targeted'].includes(buildImpactPlan({ files: [real(file)] }).lanes.e2e.mode), file);
  }
  for (const file of ['src/shared/lib/cn.test.ts', 'src/widgets/agent-talk-panel/model/use-remembered-tool.test.tsx']) {
    assert.equal(buildImpactPlan({ files: [real(file)] }).lanes.e2e.mode, 'skip', file);
  }
});

test('a merge group builds every lane and says why', () => {
  // A merge group stacks pull requests on today's main, so the combination has
  // no prior evidence at all. Narrowing it to one pull request's paths would
  // test the part and merge the whole.
  const plan = decide({
    base: 'aaaaaaa',
    head: 'bbbbbbb',
    files: ['README.md'],
    eventName: 'merge_group',
  });
  assert.equal(plan.full, true);
  assert.match(plan.reason, /merge group/);
  assert.equal(plan.lanes.unit.mode, 'full');
  assert.equal(plan.lanes.mcp.mode, 'full');
  assert.equal(plan.lanes.e2e.mode, 'full');
  assert.equal(plan.lanes.e2e.staticExport, true);
  assert.equal(plan.lanes.e2e.webSurface, true);
});

test('a run of main or a manual run given a base plans what changed since it, and without one every lane', () => {
  for (const eventName of ['repository_dispatch', 'workflow_dispatch']) {
    const plan = (base, files) => decide({ base, head: 'after', files, eventName });
    const code = plan('before', ['src/shared/lib/cn.ts']);
    assert.equal(code.full, false, eventName);
    assert.match(code.reason, /affected evidence only/, eventName);
    assert.equal(code.lanes.unit.mode, 'affected', eventName);
    assert.equal(code.lanes.unit.knip, false, 'the whole-graph analyzer waits for a full run');
    assert.equal(code.lanes.mcp.mode, 'skip', eventName);
    assert.equal(plan('before', ['README.md']).lanes.e2e.mode, 'skip', eventName);
    assert.equal(plan(null, ['README.md']).full, true, eventName);
  }
});

test('a run of main compares with the last green commit it contains, and runs every lane without one', async () => {
  const { join } = await import('node:path');
  const cwd = mkdtempSync(join(tmpdir(), 'atlas-push-plan-'));
  try {
    const git = (...args) => execFileSync('git', args, { cwd, encoding:'utf8', stdio:['ignore','pipe','pipe'] }).trim();
    const commit = (file) => { writeFileSync(join(cwd,file),file); git('add','.'); git('commit','-m',file); return git('rev-parse','HEAD'); };
    git('init'); git('config','user.email','test@example.com'); git('config','user.name','Test');
    const green = commit('README.md'); const red = commit('AGENTS.md'); const head = commit('SECURITY.md');
    git('update-ref','refs/remotes/origin/main','HEAD');
    const script = new URL('./classify-change.mjs', import.meta.url).pathname;
    const output = join(cwd, 'output');
    const run = (greens, { args = [] } = {}) => {
      writeFileSync(output, '');
      const said = execFileSync(process.execPath,[script,'--event=repository_dispatch',...args],{
        cwd, encoding:'utf8', env:{...process.env, GITHUB_OUTPUT:output, GREEN_COMMITS:greens},
      });
      return said + readFileSync(output, 'utf8').split('\n').filter((line) => /^(?:base|machines)=/.test(line)).join('\n');
    };
    const unrelated = git('commit-tree',git('rev-parse','HEAD^{tree}'),'-m','unrelated');
    const contained = run(`${unrelated} ${green}`);
    assert.match(contained, /unit=focused perf=skip mcp=skip playwright=skip .* affected evidence only/);
    assert.ok(contained.includes(`base=${green}`), 'the commit between was never green, so the plan reaches behind it');
    // A run of this tree judged its own change from the commit before this one.
    const reused = run(`${red} ${green}`, { args: ['--reused-run=48744851600'] });
    assert.match(reused, /machines=0 gates=false unit=skip .*Checks run 48744851600 passed every job/);
    assert.match(reused, /^machines=\[\]$/m);
    assert.doesNotMatch(run(green, { args: ['--reused-run=48744851600'] }), /passed every job/, 'what lies under it was not green');
    for (const bad of ['', '0', '12; rm -rf /', '-1']) assert.doesNotMatch(run(red, { args: [`--reused-run=${bad}`] }), /passed every job/, bad);
    for (const greens of ['', head, '0'.repeat(40), 'a'.repeat(40), unrelated]) {
      const whole = run(greens);
      assert.match(whole, /unit=full perf=full mcp=full playwright=full/, greens);
      assert.ok(whole.includes(`base=${red}`), 'a ratchet still compares with the commit before this one');
    }
  } finally { rmSync(cwd,{recursive:true,force:true}); }
});

test('the Checks run of main hands its planner the green commits and the passing run of its tree', () => {
  const checks = readFileSync(new URL('../../.github/workflows/checks.yml', import.meta.url), 'utf8');
  const plan = checks.split('\n').find((line) => line.includes('node scripts/ci/classify-change.mjs --event'));
  assert.match(plan, /--reused-run="\$REUSED_RUN"/);
  const find = /- name: Find a passing run of this tree\n([\s\S]*?)\n\n/.exec(checks)?.[1] ?? '';
  assert.match(find, /if: github\.event_name == 'repository_dispatch'/, 'only a run of main reuses a verdict');
  assert.match(find, /--workflow=checks\.yml/);
  assert.match(find, /--tree="\$\(git rev-parse 'HEAD\^\{tree\}'\)" --exclude-run="\$GITHUB_RUN_ID"/);
  // A pull request's run skips the canary job itself, so only that job is exempt.
  assert.deepEqual([...find.matchAll(/--exempt-job="([^"]+)"/g)].map((match) => match[1]), ['Windows install canary']);
  assert.match(checks, /REUSED_RUN: \$\{\{ steps\.tree\.outputs\.run \}\}/);
  const green = /- name: Read which commits of main passed\n([\s\S]*?)\n\n/.exec(checks)?.[1] ?? '';
  for (const part of ["if: github.event_name == 'repository_dispatch'", '--workflow checks.yml', '--branch main', '--event repository_dispatch', '--status success']) assert.ok(green.includes(part), part);
  // GitHub runs a step with `bash -e`; `gh` stands in as a shell function.
  const body = green.split('run: |\n')[1];
  const folder = mkdtempSync(path.join(tmpdir(), 'oa-green-'));
  try {
    const output = path.join(folder, 'output');
    const read = (gh) => spawnSync('bash', ['-e', '-c', `gh() { ${gh}; }\n${body}`], { encoding: 'utf8', env: { ...process.env, GITHUB_REPOSITORY: 'o/r', GITHUB_OUTPUT: output } });
    assert.equal(read('echo abc def').status, 0);
    assert.equal(readFileSync(output, 'utf8'), 'commits=abc def\n');
    assert.notEqual(read('return 1').status, 0, 'a list GitHub does not give must not read as no green commit');
  } finally { rmSync(folder, { recursive: true, force: true }); }
  assert.match(checks, /GREEN_COMMITS: \$\{\{ steps\.green\.outputs\.commits \}\}/);
  assert.match(checks, /^      DECISION_BASE_REF: \$\{\{ needs\.plan\.outputs\.base \}\}$/m);
});

test('checks runs exhaustively only by hand, the browser suite also nightly as a whole dispatch, both isolated from the runs of main', async () => {
  const { readFileSync } = await import('node:fs');
  const read = (name) => readFileSync(new URL(`../../.github/workflows/${name}.yml`, import.meta.url), 'utf8');
  for (const name of ['checks', 'e2e']) assert.match(read(name), /^  workflow_dispatch:/m);
  // A schedule is best-effort on GitHub, so Checks is dispatched; the browser suite's nightly run has a landing fallback: `docs/records/decisions/2026-12-18-nightly-whole-browser-run-on-main-29c6a102-5a6b-4c8f-b1b8-d9f65afd365f.md`.
  assert.doesNotMatch(read('checks'), /^  schedule:/m);
  assert.match(read('e2e'), /^  schedule:/m);
  assert.match(read('e2e'), /--event="\$\{EVENT_NAME\/schedule\/workflow_dispatch\}"/);
  const checks = read('checks');
  const group = checks.split('\n').find((line) => line.startsWith('  group:'));
  assert.match(group, /github\.event_name == 'workflow_dispatch'/);
  assert.match(group, /'full'? \|\|.*'change' \}\}$/);
  // The browser suite runs only on dispatch, never cancelled; a dispatch that plans
  // from a named base gets its own group, so it never replaces a whole run waiting on the same ref.
  const e2eGroup = read('e2e').split('\n').find((line) => line.startsWith('  group:'));
  assert.match(e2eGroup, /inputs\.plan_from \|\| 'whole'/);
});

test('browser execution inputs promote only browser evidence', () => {
  for (const file of ['scripts/data/playwright-file-durations.json', 'scripts/ci/run-playwright-ci.mjs']) {
    const plan=buildImpactPlan({files:[file]});
    assert.equal(plan.full,false);
    assert.equal(plan.lanes.e2e.mode,'full');
    assert.equal(plan.lanes.mcp.mode,'skip');
    assert.notEqual(plan.lanes.unit.mode,'full');
    assert.ok(!plan.lanes.gates.commands.includes('pnpm lint'));
    assert.ok(plan.lanes.gates.commands.includes('node --test scripts/ci/run-playwright-ci.test.mjs'));
  }
});

test('exhaustive architecture coverage is owned once across the three lanes', () => {
  assert.ok(!FULL_LANE_COMMANDS.gates.includes('pnpm test:architecture'));
  for(const command of ['pnpm package:check']) assert.ok(FULL_LANE_COMMANDS.gates.includes(command));
  for(const command of ['pnpm test:mcp:unit','pnpm test:mcp:rpc']) assert.ok(FULL_LANE_COMMANDS.mcp.includes(command));
  assert.ok(FULL_LANE_COMMANDS.unit.includes('pnpm test:run'));
});

/*
 * The performance ratios get a runner of their own (`checks.yml`, `perf`), so the plan says when
 * that runner is worth starting: only when a changed path could sit in a measurement file's
 * import graph, which Vitest then resolves with `--changed`.
 */
test('the perf lane starts only for code a measurement could import, and on every full plan', () => {
  const mode = ({ files = [], ...options }) => buildImpactPlan({ files: files.map(real), ...options }).lanes.perf.mode;
  assert.equal(mode({ files: ['src/shared/lib/open-vault/validation-protocol.ts'] }), 'affected');
  assert.equal(mode({ files: ['src/views/project-detail/model/project-lead.perf.test.ts'] }), 'affected');
  // The import graph decides, wherever the imported code lives.
  assert.equal(mode({ files: ['tests/helpers/work-clock.ts'] }), 'affected');
  // No measurement imports the MCP launcher: the server answers over stdio, and a contract starts it.
  assert.equal(mode({ files: ['mcp/src/index.js'] }), 'skip');
  assert.equal(mode({ files: ['src/app/routes/$locale/_app/index.tsx'] }), 'skip');
  assert.equal(mode({ files: ['src/shared/lib/cn.test.ts'] }), 'skip');
  assert.equal(mode({ files: ['docs/DESIGN-SYSTEM.md'] }), 'skip');
  assert.equal(mode({ files: ['tests/contract/ci-gates/workflow-budgets.contract.test.ts'] }), 'skip');
  // A vanished module is in nobody's import graph, so `--changed` could not find its users.
  assert.equal(mode({ files: [], deletedFiles: ['src/shared/lib/open-vault/validation-protocol.ts'] }), 'full');
  // The Vitest configuration decides what the perf project is.
  for (const file of ['vitest.config.ts', 'scripts/ci/vitest-isolation.mjs', 'scripts/ci/vitest-page-environment.mjs']) assert.equal(mode({ files: [file] }), 'full');
  assert.equal(mode({ files: [], forceFull: true }), 'full');
  // The plan survives the encode/validate round trip the workflow performs.
  const plan = buildImpactPlan({ files: ['src/shared/lib/open-vault/validation-protocol.ts'] });
  assert.equal(decodePlan(encodePlan(plan)).lanes.perf.mode, 'affected');
  assert.throws(
    () => decodePlan(encodePlan({ ...plan, lanes: { ...plan.lanes, perf: { mode: 'sometimes' } } })),
    /perf verdict/,
  );
});

test('CI regression-test edits run their checks without promoting unrelated product lanes', () => {
  for (const file of [
    'scripts/ci/classify-change.test.mjs', 'scripts/ci/run-ci-lane.test.mjs',
    'scripts/lib/ci/focused-check-suggestions.test.mjs', 'scripts/lib/import-graph/test-reach.test.mjs',
    'scripts/ci/run-playwright-ci.test.mjs', 'scripts/web/serve-built-folder.test.mjs',
  ]) {
    const plan = buildImpactPlan({ files: [file] });
    assert.equal(plan.full, false, file);
    assert.notEqual(plan.lanes.unit.mode, 'full', file);
    for (const lane of ['perf', 'mcp', 'e2e']) assert.equal(plan.lanes[lane].mode, 'skip', `${file}: ${lane}`);
    assert.equal(plan.lanes.e2e.staticExport, false, file);
    assert.equal(plan.lanes.e2e.webSurface, false, file);
    assert.ok(plan.lanes.gates.commands.some((command) => command.includes(file) && command.includes('node --test')), file);
    const implementation = file.replace('.test.mjs', '.mjs');
    // The planner and the browser executor run the whole suite; the static server reaches it broadly.
    const browser = implementation === 'scripts/web/serve-built-folder.mjs' ? 'smoke' : 'full';
    const runtime = buildImpactPlan({ files: [implementation] });
    assert.equal(runtime.lanes.e2e.mode, browser, implementation);
    const mixed = buildImpactPlan({ files: [file, implementation] });
    assert.equal(mixed.lanes.e2e.mode, browser, `${implementation} with its test`);
  }
});

test('every plan audits vault paths and validates the notes, because a move or a rule anywhere can break one', () => {
  for (const files of [['scripts/landing/pr-land.mjs'], ['docs/FEATURES.md'], ['src/widgets/agent-talk-panel/ui/TalkPermissionCard.tsx'], ['package.json'], ['scripts/ci/classify-change.mjs']]) {
    const { commands } = buildImpactPlan({ files }).lanes.gates;
    for (const command of ['pnpm vault:audit', 'pnpm vault:validate']) assert.ok(commands.includes(command), `${files[0]}: ${command}`);
  }
});

test('tsconfig and every script the browser build runs are broad browser inputs', () => {
  const build = browserBuildFiles();
  for (const path of ['scripts/web/build-app-and-site.mjs', 'scripts/web/site/prerender-site.mjs', 'scripts/vite/atlas-app-folder.ts', 'scripts/desktop/check-app-folder.mjs', 'scripts/docs-vault/build-docs-vault.mjs', 'scripts/i18n/build-messages.mjs', 'scripts/prepare-worktree.mjs']) {
    assert.ok(build.includes(path), path);
  }
  for (const path of ['tsconfig.json', 'scripts/web/site/prerender-site.mjs', 'scripts/docs-vault/build-docs-vault.mjs']) {
    const { e2e } = buildImpactPlan({ files: [path] }).lanes;
    assert.deepEqual([e2e.mode, e2e.staticExport, e2e.webSurface], ['smoke', true, true], path);
  }
  assert.equal(buildImpactPlan({ files: ['scripts/landing/pr-land.mjs'] }).lanes.e2e.mode, 'skip');
});

test('a run of main reuses the verdict of a run that passed every job on its exact tree, and nothing else does', () => {
  const head = 'a'.repeat(40); const tree = 'b'.repeat(40);
  const plan = decide({ base: 'c'.repeat(40), head, files: ['src/shared/lib/cn.ts'], eventName: 'repository_dispatch' });
  const reused = reuseTreeVerdict(plan, { eventName: 'repository_dispatch', run: '48744851600', head, tree });
  const decoded = decodePlan(encodeLanePlan(reused));
  assert.equal(decoded.full, false);
  assert.equal(decoded.lanes.gates.run, false);
  for (const lane of ['unit', 'perf', 'mcp', 'e2e']) assert.equal(decoded.lanes[lane].mode, 'skip', lane);
  assert.deepEqual(decoded.reusedFrom, { run: 48744851600, commit: head, tree });
  assert.match(decoded.reason, /Checks run 48744851600 passed every job on this exact tree/);
  assert.deepEqual(machinesFor(decoded), [], 'a reused tree takes no machine');
  for (const lane of ['gates', 'unit', 'perf', 'mcp']) assert.deepEqual(commandsForLane({ lane, plan: decoded, eventName: 'repository_dispatch' }), [], lane);
  assert.equal(plan.lanes.unit.mode, 'affected', 'reuse must not mutate the fallback plan');
  for (const options of [
    { eventName: 'pull_request', run: '1', head, tree }, { eventName: 'schedule', run: '1', head, tree },
    { eventName: 'repository_dispatch', run: '', head, tree }, { eventName: 'repository_dispatch', run: '0', head, tree },
    { eventName: 'repository_dispatch', run: '1e3', head, tree }, { eventName: 'repository_dispatch', run: '1', head: null, tree },
    { eventName: 'repository_dispatch', run: '1', head, tree: 'short' },
  ]) assert.equal(reuseTreeVerdict(plan, options), plan, JSON.stringify(options));
  assert.throws(() => validatePlan({ ...reused, reusedFrom: { run: 0, commit: head, tree } }), /provenance/);
  const { lanes } = buildImpactPlan({ forceFull: true });
  for (const lane of Object.keys(lanes)) {
    assert.throws(() => validatePlan({ ...reused, lanes: { ...reused.lanes, [lane]: lanes[lane] } }), /unverified lane work/, lane);
  }
});

test('a package.json change confined to scripts runs the checks for what those scripts name', () => {
  const before = { name: 'x', scripts: { a: 'node scripts/ci/run-with-retry.mjs', b: 'echo b' }, devDependencies: { knip: '1' } };
  assert.deepEqual(packageScriptChange(before, { ...before, scripts: { ...before.scripts, a: 'node scripts/ci/run-with-retry.mjs --x', c: 'echo c' } }), { changed: ['a', 'c'] });
  assert.deepEqual(packageScriptChange(before, { ...before, scripts: { b: 'echo b', a: before.scripts.a } }), { changed: [] }, 'key order is no change');
  for (const field of [{ devDependencies: { knip: '2' } }, { engines: { node: '>=24' } }, { pnpm: { overrides: {} } }, { version: '2.0.0' }]) {
    assert.equal(packageScriptChange(before, { ...before, ...field }), null, JSON.stringify(field));
  }
  assert.equal(packageScriptChange(null, before), null);

  const plan = buildImpactPlan({ files: ['package.json'], packageScripts: { changed: ['test:ci:impact'] } });
  assert.equal(plan.full, false, plan.reason);
  assert.match(plan.reason, /package\.json scripts changed \(test:ci:impact\)/);
  for (const command of PACKAGE_SCRIPT_CHECKS) {
    assert.ok(plan.lanes.gates.commands.includes(command), command);
  }
  assert.ok(plan.lanes.gates.commands.includes('pnpm test:ci:impact'), 'the files the script names select their checks');
  assert.notEqual(plan.lanes.unit.mode, 'full');
  assert.equal(plan.lanes.unit.knip, false);
  assert.equal(plan.lanes.mcp.mode, 'skip');
  assert.equal(plan.lanes.perf.mode, 'skip');
  assert.ok(!plan.lanes.gates.commands.includes('pnpm licenses:check'), 'no dependency changed');
  assert.doesNotThrow(() => validatePlan(plan));

  assert.equal(buildImpactPlan({ files: ['package.json'] }).full, true, 'without a scripts-only diff it stays exhaustive');
  assert.equal(buildImpactPlan({ files: ['package.json', 'pnpm-lock.yaml'], packageScripts: { changed: ['a'] } }).full, true);
  const build = buildImpactPlan({ files: ['package.json'], packageScripts: { changed: ['build'] } });
  assert.equal(build.full, false);
  assert.ok(build.lanes.e2e.unmappedPaths.includes('package.json'), 'a build script change reaches every screen');
});

test('a check-rule edit runs the advisor tests, not every lane', () => {
  for (const file of ['scripts/lib/check-rules/mcp.mjs', 'scripts/lib/check-rules/docs.mjs']) {
    const plan = buildImpactPlan({ files: [file] });
    assert.equal(plan.full, false, file);
    assert.ok(plan.lanes.gates.commands.includes('pnpm test:checks:changed'), file);
    assert.ok(plan.lanes.gates.commands.includes('pnpm test:ci:impact'), file);
    assert.notEqual(plan.lanes.unit.mode, 'full', file);
    assert.equal(plan.lanes.unit.knip, false, file);
    assert.equal(plan.lanes.mcp.mode, 'skip', file);
    assert.notEqual(plan.lanes.e2e.mode, 'full', file);
  }
  assert.equal(buildImpactPlan({ files: ['scripts/lib/ci/focused-check-suggestions.mjs'] }).lanes.mcp.mode, 'full', 'the advisor itself stays planner surface');
});

test('a crate the layout program is built from reruns every test asking it as a related sweep', () => {
  const reruns = (file) => buildImpactPlan({ files: [file] }).lanes.unit.extraCommands.some((command) => isRelatedSweep(command) && command.includes(SITE_DATA_MODULE));
  for (const file of ['src-tauri/crates/map-layout/src/fit.rs', 'src-tauri/crates/vault-document/src/lib.rs', 'src-tauri/Cargo.lock']) assert.ok(reruns(file), file);
  assert.ok(!reruns('src-tauri/crates/mcp-server/src/tools.rs'));
});

test('the readers of a changed file join the affected run as one related sweep, split over every shard', () => {
  const sweep = `pnpm exec vitest related --run --passWithNoTests --exclude='tests/contract/**' ${SITE_DATA_MODULE} 'src/app/a$b.test.ts'`;
  const plan = buildImpactPlan({ files: ['README.md'] });
  plan.lanes.unit = { ...plan.lanes.unit, mode: 'focused', affected: false, extraCommands: [sweep] };
  const commands = commandsForLane({ lane: 'unit', plan, base: 'a'.repeat(40), shard: '2/3' });
  assert.ok(commands.some((command) => command.startsWith(sweep) && command.includes('--shard=2/3')), commands.join('\n'));
  plan.lanes.unit = { ...plan.lanes.unit, mode: 'affected', affected: true };
  const joined = commandsForLane({ lane: 'unit', plan, base: 'a'.repeat(40), shard: '1/3' });
  assert.ok(joined.some((command) => command.startsWith('node scripts/ci/vitest-related-changed.mjs') && command.includes(`${SITE_DATA_MODULE} 'src/app/a$b.test.ts'`)), joined.join('\n'));
  assert.ok(!joined.some((command) => command.startsWith(sweep)), 'the sweep ran twice');
});

