import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { globSync, readFileSync } from 'node:fs';
import test from 'node:test';

import { suggestFocusedChecks } from '../lib/ci/focused-check-suggestions.mjs';
import { RUST_LINT_COMMAND, WINDOWS_RUST_LINT_COMMAND, isRustCrateTestCommand } from '../lib/check-rules/desktop.mjs';
import { commandsForLane } from './run-ci-lane.mjs';
import { importClosure, readTestReach } from '../lib/import-graph/test-reach.mjs';
import { siteDataProgramPath } from '../packaging/build-site-data.mjs';
import { JOB_OF_OUTPUT } from './rust-impact.mjs';
import {
  CORE_CONTRACT_DIRECTORIES,
  coreContractFiles,
  FORBIDDEN_PATTERN_CONTRACTS,
  LOADED_MESSAGE_CONTRACTS,
  ratchetContractFiles,
  browserBuildFiles,
  buildImpactPlan,
  compilesRust,
  withoutSubsetsOfWholeFiles,
  decide,
  decodePlan,
  encodeLanePlan,
  encodePlan,
  FULL_LANE_COMMANDS,
  NATIVE_TOOLCHAIN_COMMANDS,
  PROGRAM_SIZE_COMMAND,
  unitUsesAllShards,
  isRelatedSweep,
  lanesNeedingLayoutProgram,
  commandLane,
  gateRunsSiteData,
  VAULT_VALIDATOR_CLIENT,
  layoutProgramUse,
  needsMcpProgram,
  programSizePlanned,
  gatesLaneCommands,
  gatesUseCargo,
  packageScriptChange,
  PACKAGE_SCRIPT_CHECKS,
  reuseReviewedMainPlan,
  reuseTreeVerdict,
  fullBrowserAfterMerge,
  validatePlan,
} from './classify-change.mjs';
import { LAYOUT_PROGRAM_CLIENT, LAYOUT_PROGRAM_SWEEP, SOURCE_TEXT_CLIENT } from '../lib/check-rules/map-layout.mjs';

test('only a proven main push reuses every lane while retaining changed-path evidence', () => {
  const base = 'a'.repeat(40); const head = 'b'.repeat(40);
  const plan = buildImpactPlan({ files: ['scripts/ci/classify-change.mjs'] });
  const proof = { skip: true, commit: head, tree: 'c'.repeat(40), reviewedHead: 'd'.repeat(40), pullRequest: 12 };
  const reused = reuseReviewedMainPlan(plan, proof, { eventName: 'push', base, head });
  const decoded = decodePlan(encodePlan(reused));
  assert.equal(decoded.full, false);
  assert.deepEqual(decoded.paths, plan.paths);
  assert.equal(decoded.lanes.gates.run, false);
  for (const lane of ['unit', 'perf', 'mcp', 'e2e']) assert.equal(decoded.lanes[lane].mode, 'skip');
  assert.equal(decoded.reusedFrom.tree, proof.tree);
  assert.equal(plan.full, true, 'reuse must not mutate the original fallback plan');
  for (const options of [
    { eventName: 'pull_request', base, head }, { eventName: 'schedule', base, head },
    { eventName: 'workflow_dispatch', base, head }, { eventName: 'merge_group', base, head },
    { eventName: 'push', base: null, head }, { eventName: 'push', base, head: 'e'.repeat(40) },
  ]) assert.equal(reuseReviewedMainPlan(plan, proof, options), plan);
  for (const invalid of [undefined, { ...proof, skip: false }, { ...proof, tree: '' }, { ...proof, pullRequest: 0 }]) {
    assert.equal(reuseReviewedMainPlan(plan, invalid, { eventName: 'push', base, head }), plan);
  }
  const unknown = buildImpactPlan({ files: ['unknown-system/input'] });
  assert.equal(reuseReviewedMainPlan(unknown, proof, { eventName: 'push', base, head }), unknown);
});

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

test('prose-only PRs run only the core contracts beside their documentation gates', () => {
  const plan = buildImpactPlan({ files: ['README.md'] });

  assert.equal(plan.full, false);
  assert.equal(plan.lanes.unit.mode, 'focused');
  assert.equal(plan.lanes.unit.affected, false);
  assert.equal(plan.lanes.unit.knip, false);
  assert.deepEqual(plan.lanes.unit.contractFiles, coreContractFiles());
  assert.equal(unitUsesAllShards(plan.lanes.unit), false, 'the core alone stays on one runner');
  assert.equal(plan.lanes.mcp.mode, 'skip');
  assert.equal(plan.lanes.e2e.mode, 'skip');
  assert.equal(plan.lanes.e2e.staticExport, false);
  assert.equal(plan.lanes.e2e.webSurface, false);
  assert.ok(plan.lanes.gates.commands.includes('pnpm docs:links'));
});

test('app tests run affected Vitest and the test-source ratchets without waking Playwright', () => {
  const plan = buildImpactPlan({ files: ['src/shared/lib/cn.test.ts'] });

  assert.equal(plan.lanes.unit.mode, 'affected');
  assert.equal(plan.lanes.unit.affected, true);
  assert.equal(plan.lanes.unit.contract, 'focused');
  assert.deepEqual(plan.lanes.unit.contractFiles, [...new Set([
    'tests/contract/ci-gates/test-title-language.contract.test.ts',
    'tests/contract/ci-gates/unit-test-load-safety.contract.test.ts',
    'tests/contract/ci-gates/unread-fixtures.contract.test.ts',
    'tests/contract/ci-gates/vitest-shared-context.contract.test.ts',
    ...coreContractFiles(),
    ...ratchetContractFiles(),
  ])].sort());
  assert.equal(plan.lanes.e2e.mode, 'skip');
});

test('a stylesheet change runs the token gates that read it whole', () => {
  for (const file of ['app/globals.css', 'app/styles/tokens.css']) {
    const { contract, contractFiles } = buildImpactPlan({ files: [file] }).lanes.unit;
    assert.equal(contract, 'focused', file);
    for (const gate of [
      'tests/contract/design-tokens/design-doc-token-integrity.contract.test.ts',
      'tests/contract/design-tokens/undeclared-token-ref.contract.test.ts',
      'tests/contract/design-tokens/quaternary-ink-surface.contract.test.ts',
    ]) assert.ok(contractFiles.includes(gate), `${file} -> ${gate}`);
  }
});

test('a widely imported source leaves related tests to the sharded affected run', () => {
  const plan = buildImpactPlan({ files: ['src/shared/ui/control-class.ts'] });

  assert.equal(plan.lanes.unit.affected, true);
  assert.equal(
    plan.lanes.unit.extraCommands.some((command) => command.startsWith('pnpm exec vitest related ')),
    false,
    'vitest related repeated the affected run unsharded on shard 1',
  );
});

test('code outside app and src runs every suite and contract its importers reach', () => {
  const unit = buildImpactPlan({ files: ['scripts/lib/desktop-release/release-secret-env.mjs'] }).lanes.unit;
  assert.equal(unit.affected, true, 'a src suite imports this release script module');
  assert.equal(unit.contract, 'focused');
  assert.ok(unit.contractFiles.includes('tests/contract/release/release-preflight.contract.test.ts'));
  assert.equal(unitUsesAllShards(unit), true);
});

test('the MCP launcher is reached by contracts that start it, and by no src suite', () => {
  const unit = buildImpactPlan({ files: ['mcp/src/index.js'] }).lanes.unit;
  assert.equal(unit.affected, false, 'no src suite imports the launcher, so --changed selects nothing');
  assert.equal(unit.contract, 'focused');
  assert.ok(unit.contractFiles.includes('tests/contract/security/mcp-vault-safety.contract.test.ts'));
  assert.equal(unitUsesAllShards(unit), false);
});

test('a message part runs the suites importing the composed catalogue on every shard, and the core contracts', () => {
  const unit = buildImpactPlan({ files: ['messages/en/library.json'] }).lanes.unit;
  assert.equal(unit.affected, false, 'no module imports a part, so --changed would select nothing');
  assert.equal(unit.contract, 'focused', 'the full contract sweep runs after the merge');
  for (const core of coreContractFiles()) assert.ok(unit.contractFiles.includes(core), core);
  assert.ok(unit.extraCommands.some(isRelatedSweep));
  assert.equal(unitUsesAllShards(unit), true);
});

test('a deleted file still imported somewhere runs the suites that import it by name', () => {
  const unit = buildImpactPlan({ files: [], deletedFiles: ['scripts/lib/desktop-release/release-secret-env.mjs'] }).lanes.unit;
  const stale = 'src/views/download/lib/release/release-facts.test.ts';
  assert.ok(unit.extraCommands.some((command) => command.split(' ').includes(stale)));
  assert.ok(unit.contractFiles.includes('tests/contract/release/release-preflight.contract.test.ts'));
});

test('a filesystem-scanned UI file runs affected units, contracts, and mapped e2e only', () => {
  const plan = buildImpactPlan({
    files: ['src/widgets/docs-vault/ui/DocsVaultEditor.tsx'],
  });

  assert.equal(plan.lanes.unit.mode, 'affected');
  assert.equal(plan.lanes.unit.contract, 'focused', 'the full contract sweep runs after the merge');
  assert.equal(plan.lanes.unit.knip, false, 'the whole-graph analyzer runs after the merge');
  assert.ok(plan.lanes.unit.contractFiles.includes('tests/contract/security/workflow-security.contract.test.ts'));
  assert.equal(plan.lanes.mcp.mode, 'skip');
  assert.equal(plan.lanes.e2e.mode, 'targeted');
  assert.deepEqual(plan.lanes.e2e.specs, [
    'tests/e2e/design-audits/document-scroll-lock.spec.ts',
    'tests/e2e/library/docs/docs-deeplink.spec.ts',
  ]);
});

test('an unmapped rendered dependency fails closed to the smoke suite', () => {
  const plan = buildImpactPlan({ files: ['src/views/guide/ui/GuidePage.tsx'] });

  assert.equal(plan.lanes.e2e.mode, 'smoke');
  assert.deepEqual(plan.lanes.e2e.unmappedPaths, [
    'src/views/guide/ui/GuidePage.tsx',
  ]);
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

test('the program-size check runs, with the program built, when any crate the MCP program links changes', () => {
  const crates = [...linkedCrates('mcp-server')];
  assert.ok(crates.length > 10, `mcp-server links only ${crates.join(', ')}; the manifest reader is stale`);
  const files = [
    ...crates.flatMap((crate) => [`src-tauri/crates/${crate}/src/lib.rs`, `src-tauri/crates/${crate}/Cargo.toml`]),
    'src-tauri/crates/mcp-server/src/main.rs',
    'src-tauri/crates/mcp-server/surface/instructions.txt',
    'src-tauri/Cargo.toml',
    'src-tauri/Cargo.lock',
  ];
  const unplanned = files.filter((file) => {
    const gates = buildImpactPlan({ files: [file] }).lanes.gates;
    return !gates.commands.includes(PROGRAM_SIZE_COMMAND) || !gates.needsMcp;
  });
  assert.deepEqual(unplanned, [], 'a change that can grow the release program must run its size check in the gates lane');
  assert.ok(FULL_LANE_COMMANDS.gates.includes(PROGRAM_SIZE_COMMAND), 'a full run measures the program too');
});

test('the plan says whether the program-size job runs, and the gates lane never builds the release program', () => {
  assert.equal(programSizePlanned(buildImpactPlan({ files: ['src-tauri/Cargo.lock'] })), true);
  assert.equal(programSizePlanned(buildImpactPlan({ files: [], forceFull: true })), true);
  assert.equal(programSizePlanned(buildImpactPlan({ files: ['docs/DEVELOPMENT-CHECKS.md'] })), false);
  const full = buildImpactPlan({ files: [], forceFull: true }).lanes.gates.commands;
  assert.deepEqual(gatesLaneCommands(full), full.filter((command) => command !== PROGRAM_SIZE_COMMAND));
  assert.equal(compilesRust(gatesLaneCommands(full)), false, 'only the size check compiles Rust among the gates');
});

test('the gates job installs the Rust toolchain only when a planned gate starts cargo', () => {
  assert.equal(gatesUseCargo(buildImpactPlan({ files: [], forceFull: true }).lanes.gates.commands), true);
  assert.equal(gatesUseCargo(buildImpactPlan({ files: ['docs/DEVELOPMENT-CHECKS.md'] }).lanes.gates.commands), false);
  assert.equal(gatesUseCargo(['pnpm notice:check']), true, 'cargo metadata needs the toolchain');
  assert.equal(gatesUseCargo(['pnpm typecheck', PROGRAM_SIZE_COMMAND]), false, 'the size check installs its own in its job');
  assert.equal(gatesUseCargo(['cargo test --manifest-path src-tauri/Cargo.toml -p confined-files --test family_boundary']), true);
});

test('a lane that compiles Rust after the cached MCP program is told so, and only then', () => {
  const full = buildImpactPlan({ files: [], forceFull: true }).lanes;
  assert.equal(compilesRust(full.gates.commands), true, 'a full run checks the release program size');
  assert.equal(compilesRust(full.mcp.commands), true, 'a full run builds the differential program');
  assert.equal(compilesRust(FULL_LANE_COMMANDS.unit), false);
  const docs = buildImpactPlan({ files: ['docs/DEVELOPMENT-CHECKS.md'] }).lanes;
  assert.equal(docs.gates.needsMcp, true);
  assert.equal(compilesRust(docs.gates.commands), false, 'a documentation change restores the program alone');
});

test('a focused MCP wrapper is dropped only when another planned script runs its whole file', () => {
  const scripts = {
    'test:mcp:dogfood': 'node --test scripts/dogfood/dogfood-mcp-walk.test.mjs',
    'test:mcp:maintenance': 'node scripts/ci/run-focused-node-test.mjs --test-name-pattern "maintenance" scripts/dogfood/dogfood-mcp-walk.test.mjs',
    'test:mcp:rpc': 'node scripts/ci/run-focused-node-test.mjs --test-name-pattern "lifecycle" scripts/lib/mcp-test-rpc.test.mjs',
  };
  const planned = ['pnpm test:mcp:maintenance', 'pnpm test:mcp:rpc', 'pnpm docs:surface:check'];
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
    'src-tauri/src/vault/write.rs',
    'src-tauri/crates/vault-index/src/lib.rs',
    'src-tauri/Cargo.toml',
    'src-tauri/clippy.toml',
  ];
  for (const path of changes) {
    const named = suggestFocusedChecks([path]).commands.map((row) => row.command);
    assert.ok(named.includes(RUST_LINT_COMMAND), `${path} must name the Rust lint`);
    const plan = buildImpactPlan({ files: [path] });
    for (const lane of ['gates', 'unit', 'mcp']) {
      for (const command of commandsForLane({ lane, plan, base: 'abc123', platform: 'linux' })) {
        assert.notEqual(command, RUST_LINT_COMMAND, `${path} would run the Rust lint on the ${lane} lane`);
        assert.notEqual(command, WINDOWS_RUST_LINT_COMMAND, `${path} would run the Windows Rust lint on the ${lane} lane`);
        assert.ok(!isRustCrateTestCommand(command), `${path} would run a crate's tests on the ${lane} lane`);
      }
    }
  }
  assert.deepEqual(NATIVE_TOOLCHAIN_COMMANDS, [RUST_LINT_COMMAND, WINDOWS_RUST_LINT_COMMAND]);
  assert.ok(
    !suggestFocusedChecks(['src/features/ontology-change-review/ui/OntologyChangeReview.tsx']).commands.some(
      (row) => row.command === RUST_LINT_COMMAND,
    ),
    'a web change does not ask for the Rust lint',
  );

  const workflow = readFileSync(new URL('../../.github/workflows/windows-beta-check.yml', import.meta.url), 'utf8');
  const [clippy, format] = RUST_LINT_COMMAND.split(' && ').slice(1);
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
  for (const [name, command] of [['lint-rust-windows', windowsClippy], ['lint-rust-macos', clippy]]) {
    assert.ok(job(name).includes(`run: ${command}`), `${name} must run: ${command}`);
    assert.match(job(name), /components: clippy/);
    const sidecarAt = job(name).search(/run: (?:pnpm mcp:build-binary|node scripts\/packaging\/build-mcp-binary\.mjs|mkdir -p src-tauri\/binaries && touch src-tauri\/binaries\/ontology-atlas-mcp-)/);
    assert.ok(sidecarAt > -1 && sidecarAt < job(name).indexOf(`run: ${command}`), `${name} places the sidecar before the first cargo call`);
  }
  assert.match(job('lint-rust-macos'), /runs-on: macos-15/);
  // Rustfmt is the same on every OS: it runs once, early and on its own, and a reused run must have passed it.
  assert.ok(job('format-rust').includes(`run: ${format}`), 'rustfmt runs in format-rust');
  assert.match(job('format-rust'), /components: rustfmt/);
  assert.match(job('format-rust'), /runs-on: ubuntu-latest/);
  assert.doesNotMatch(job('format-rust'), /\n {4}needs:/, 'format-rust waits for no other job');
  const formatName = /\n {4}name: (.+)\n/.exec(job('format-rust'))?.[1];
  assert.ok(!Object.values(JOB_OF_OUTPUT).includes(formatName), 'a reused run may skip rustfmt');
  for (const trigger of ['src-tauri/**', 'rust-toolchain.toml', '.github/workflows/build-release-files.yml']) {
    assert.equal(workflow.split(`- "${trigger}"`).length - 1, 2, `pull_request and push both trigger on ${trigger}`);
  }

  // One toolchain everywhere: the file, the lint jobs and the release jobs agree, and none floats.
  const channel = /^channel = "([^"]+)"$/m.exec(readFileSync(new URL('../../rust-toolchain.toml', import.meta.url), 'utf8'))?.[1];
  assert.match(channel ?? '', /^\d+\.\d+\.\d+$/, 'rust-toolchain.toml pins an exact version');
  for (const file of ['build-release-files.yml', 'windows-beta-check.yml']) {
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

test('unknown paths and planner changes fail closed to exhaustive verification', () => {
  for (const [path, browser] of [['new-runtime/entry.wasm', 'smoke'], ['scripts/ci/run-ci-lane.mjs', 'full'], ['scripts/ci/merge-smoke-specs.mjs', 'full']]) {
    const plan = buildImpactPlan({ files: [path] });
    assert.equal(plan.full, true);
    assert.equal(plan.lanes.unit.mode, 'full');
    assert.equal(plan.lanes.mcp.mode, 'full');
    // Only a planner change runs the whole browser suite before merge; the rest runs after it.
    assert.equal(plan.lanes.e2e.mode, browser, path);
    assert.equal(plan.lanes.e2e.staticExport, true);
    assert.equal(plan.lanes.e2e.webSurface, true);
  }
});

test('deletions still participate in rule mapping without becoming direct file arguments', () => {
  const plan = buildImpactPlan({
    deletedFiles: ['tests/contract/obsolete.contract.test.ts'],
  });

  assert.equal(plan.lanes.unit.contract, 'focused');
  assert.ok(!plan.lanes.unit.contractFiles.includes('tests/contract/obsolete.contract.test.ts'));
  for (const core of coreContractFiles()) assert.ok(plan.lanes.unit.contractFiles.includes(core), core);
});

test('the core contracts are the security and vault-format directories, and never empty', () => {
  assert.deepEqual([...CORE_CONTRACT_DIRECTORIES], ['tests/contract/security', 'tests/contract/vault-format']);
  const core = coreContractFiles();
  assert.ok(core.length >= 40, `the core measured ${core.length} files`);
  for (const directory of CORE_CONTRACT_DIRECTORIES) assert.ok(core.some((path) => path.startsWith(`${directory}/`)), directory);
  assert.deepEqual(coreContractFiles(() => ['a.contract.test.ts', 'notes.md', 'nested/b.contract.test.ts']), [
    'tests/contract/security/a.contract.test.ts',
    'tests/contract/security/nested/b.contract.test.ts',
    'tests/contract/vault-format/a.contract.test.ts',
    'tests/contract/vault-format/nested/b.contract.test.ts',
  ]);
});

test('knip runs before merge only when the analyzer itself changed', () => {
  assert.equal(buildImpactPlan({ files: ['src/shared/lib/cn.ts'] }).lanes.unit.knip, false);
  assert.equal(buildImpactPlan({ files: ['scripts/quality/dead-code/scope-configs.mjs'] }).lanes.unit.knip, true);
  assert.equal(buildImpactPlan({ files: ['package.json'] }).lanes.unit.knip, true, 'a full plan keeps it');
});

test('a contract the import graph reaches runs before merge; one it does not reach waits for main', () => {
  const unit = buildImpactPlan({ files: ['scripts/lib/frontmatter-codec.mjs'] }).lanes.unit;
  assert.ok(unit.contractFiles.includes('tests/contract/vault-format/parse-frontmatter.contract.test.ts'));
  const ui = buildImpactPlan({ files: ['src/views/download/ui/DownloadPage.tsx'] }).lanes.unit;
  assert.ok(!ui.contractFiles.includes('tests/contract/ci-gates/workflow-budgets.contract.test.ts'));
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

test('gate inventories are non-empty so exhaustive mode cannot pass vacuously', () => {
  assert.ok(FULL_LANE_COMMANDS.gates.length > 0);
  assert.ok(FULL_LANE_COMMANDS.unit.length > 0);
  assert.ok(FULL_LANE_COMMANDS.mcp.length > 0);
});

test('dependency patches are known and run every exhaustive lane', () => {
  for (const file of ['patches/three@0.185.1.patch', 'patches/future-package@2.0.0.patch']) {
    const plan = buildImpactPlan({ files: [file] });
    assert.deepEqual(plan.unknownPaths, []);
    assert.equal(plan.full, true);
    assert.equal(plan.lanes.gates.run, true);
    // A dependency can move any screen: the whole browser suite runs before merge.
    for (const lane of ['unit', 'perf', 'mcp', 'e2e']) assert.equal(plan.lanes[lane].mode, 'full');
    assert.equal(plan.lanes.e2e.staticExport, true);
    assert.equal(plan.lanes.e2e.webSurface, true);
  }
});

test('every currently tracked path belongs to a known impact namespace', () => {
  const files = execFileSync('git', ['ls-files'], { encoding: 'utf8' })
    .trim()
    .split('\n')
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
  assert.match(lint, /--max-warnings 0/);
});

test('every non-test source file reaches the browser; its own tests do not', () => {
  for (const file of [
    'src/widgets/ontology-map/ui/input/topology-pointer-handlers.ts',
    // A model module can break first run or sending as surely as a component.
    'src/entities/vault-session/model/local-vault/vault-starter.ts',
    'src/widgets/acp-chat-panel/model/use-vault-agent-runtime.ts',
    'app/[locale]/layout.tsx',
  ]) {
    assert.ok(['smoke', 'targeted'].includes(buildImpactPlan({ files: [file] }).lanes.e2e.mode), file);
  }
  for (const file of ['src/shared/lib/cn.test.ts', 'src/widgets/acp-chat-panel/ui/AcpChatPanel.test.tsx']) {
    assert.equal(buildImpactPlan({ files: [file] }).lanes.e2e.mode, 'skip', file);
  }
});

test('the standing vault audit asks the compiled MCP program, so every gates lane builds it', () => {
  const unrelated = buildImpactPlan({ files: ['scripts/ci/run-with-retry.mjs'] });
  assert.ok(unrelated.lanes.gates.commands.includes('pnpm vault:audit'));
  assert.equal(unrelated.lanes.gates.needsMcp, true);
});

test('the Playwright setup action is planner surface and forces the full plan', () => {
  const plan = buildImpactPlan({ files: ['.github/actions/setup-playwright/action.yml'] });
  assert.equal(plan.full, true);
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

 test('push with a verified comparison uses the same scope as a PR', () => {
  const plan = decide({base:'before', head:'after', files:['README.md'], eventName:'push'});
  assert.equal(plan.full, false);
  assert.equal(plan.lanes.unit.mode, 'focused');
  assert.equal(plan.lanes.e2e.mode, 'skip');
  assert.equal(decide({base:null, head:'after', eventName:'push'}).full, true);
});

test('a push with no passing run of its tree plans the affected lanes; a compared manual run too', () => {
  const pushed = decide({base:'before', head:'after', files:['src/shared/lib/cn.ts'], eventName:'push'});
  assert.equal(pushed.full, false);
  assert.match(pushed.reason, /affected evidence only/);
  assert.equal(pushed.lanes.unit.mode, 'affected');
  assert.equal(pushed.lanes.unit.knip, false, 'the whole-graph analyzer waits for the nightly run');
  assert.notEqual(pushed.lanes.unit.contract, 'full');
  assert.equal(pushed.lanes.mcp.mode, 'skip');
  const compared = decide({base:'before', head:'after', files:['README.md'], eventName:'workflow_dispatch'});
  assert.equal(compared.full, false);
  assert.equal(decide({base:null, head:'after', eventName:'workflow_dispatch'}).full, true);
});

test('push entrypoint uses the exact ancestor and fails closed for missing or unrelated history', async () => {
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const cwd = mkdtempSync(join(tmpdir(), 'atlas-push-plan-'));
  try {
    const git = (...args) => execFileSync('git', args, { cwd, encoding:'utf8', stdio:['ignore','pipe','pipe'] }).trim();
    git('init'); git('config','user.email','test@example.com'); git('config','user.name','Test');
    writeFileSync(join(cwd,'README.md'),'before'); git('add','.'); git('commit','-m','base');
    const before=git('rev-parse','HEAD');
    writeFileSync(join(cwd,'README.md'),'after'); git('add','.'); git('commit','-m','change');
    git('update-ref','refs/remotes/origin/main','HEAD');
    const script = new URL('./classify-change.mjs', import.meta.url).pathname;
    const run = (base) => execFileSync(process.execPath,[script,'--event=push'],{
      cwd, encoding:'utf8', env:{...process.env, GITHUB_OUTPUT:'', PUSH_BEFORE:base},
    });
    assert.match(run(before), /unit=skip perf=skip mcp=skip playwright=skip/, "a repository with no core contracts has nothing to run");
    assert.match(run(before), /affected evidence only/, 'a push with no passing run of its tree plans against the previous tip');
    const reuse = (args, base = before) => execFileSync(process.execPath,[script,'--event=push',...args],{
      cwd, encoding:'utf8', env:{...process.env, GITHUB_OUTPUT:'', PUSH_BEFORE:base},
    });
    const reused = reuse(['--reused-run=48744851600']);
    assert.match(reused, /gates=false unit=skip perf=skip mcp=skip playwright=skip .*Checks run 48744851600 passed every job/);
    assert.match(reuse(['--reused-run=48744851600'], ''), /gates=false .*Checks run 48744851600/, 'the tree decides, not the push range');
    for (const bad of ['', '0', '12; rm -rf /', '-1']) {
      assert.doesNotMatch(reuse([`--reused-run=${bad}`]), /passed every job/, bad);
    }
    for (const base of ['', '0'.repeat(40), 'a'.repeat(40), git('commit-tree',git('rev-parse','HEAD^{tree}'),'-m','unrelated')]) {
      assert.match(run(base), /unit=full perf=full mcp=full playwright=full/);
    }
  } finally { rmSync(cwd,{recursive:true,force:true}); }
});

test('the Checks push hands its planner the passing run of its tree, and never asks for the full set', async () => {
  const { readFileSync } = await import('node:fs');
  const read = (name) => readFileSync(new URL(`../../.github/workflows/${name}.yml`, import.meta.url), 'utf8');
  const checks = read('checks');
  const plan = checks.split('\n').find((line) => line.includes('node scripts/ci/classify-change.mjs'));
  assert.match(plan, /--reused-run="\$REUSED_RUN"/);
  for (const name of ['checks', 'e2e']) assert.doesNotMatch(read(name), /--main-push=full/, name);
  const find = /- name: Find a passing run of this tree\n([\s\S]*?)\n\n/.exec(checks)?.[1] ?? '';
  assert.match(find, /if: github\.event_name == 'push'/, 'only a push reuses a verdict');
  assert.match(find, /--workflow=checks\.yml/);
  assert.match(find, /--tree="\$\(git rev-parse 'HEAD\^\{tree\}'\)" --exclude-run="\$GITHUB_RUN_ID"/);
  // A pull request's run skips the canary job itself, so only that job is exempt.
  assert.deepEqual([...find.matchAll(/--exempt-job="([^"]+)"/g)].map((match) => match[1]), ['Windows install canary']);
  assert.match(checks, /REUSED_RUN: \$\{\{ steps\.tree\.outputs\.run \}\}/);
  // On a push the merge base with origin/main is HEAD itself, and a ratchet compared with HEAD
  // can never fail; the post-merge run compares with the previous tip.
  assert.match(read('checks'), /^      DECISION_BASE_REF: \$\{\{ github\.event_name == 'push' && github\.event\.before \|\| needs\.plan\.outputs\.base \}\}$/m);
});

test('ratchets run for the files they count, and message parts reach their catalogue readers', () => {
  const ratchets = ratchetContractFiles();
  assert.ok(ratchets.includes('tests/contract/security/security-surfaces.contract.test.ts'));
  assert.ok(ratchets.includes('tests/contract/ci-gates/test-title-language.contract.test.ts'));
  const ui = buildImpactPlan({ files: ['src/views/download/ui/ScreensStage.tsx'] }).lanes.unit.contractFiles;
  for (const ratchet of ratchets) assert.ok(ui.includes(ratchet), ratchet);
  assert.ok(!buildImpactPlan({ files: ['README.md'] }).lanes.unit.contractFiles.some((path) => ratchets.includes(path) && !path.includes('/security/')));
  const part = buildImpactPlan({ files: ['messages/ko/library.json'] }).lanes.unit.contractFiles;
  const nonCore = part.filter((path) => !coreContractFiles().includes(path) && !ratchets.includes(path));
  assert.ok(nonCore.length > 10, `a message part reached only ${nonCore.length} catalogue readers`);
});

test('the forbidden-pattern and loaded-message contracts run before every merge', () => {
  const core = coreContractFiles();
  for (const path of [...FORBIDDEN_PATTERN_CONTRACTS, ...LOADED_MESSAGE_CONTRACTS]) assert.ok(core.includes(path), `${path} is missing or left the core`);
  assert.ok(buildImpactPlan({ files: ['README.md'] }).lanes.unit.contractFiles.includes('tests/contract/copy/label-decoration.contract.test.ts'));
});

test('checks runs exhaustively only by hand, the browser suite also nightly as a whole dispatch, both isolated from push cancellation', async () => {
  const { readFileSync } = await import('node:fs');
  const read = (name) => readFileSync(new URL(`../../.github/workflows/${name}.yml`, import.meta.url), 'utf8');
  for (const name of ['checks', 'e2e']) assert.match(read(name), /^  workflow_dispatch:/m);
  // A schedule is best-effort on GitHub, so Checks is dispatched; the browser suite's nightly run has a landing fallback: `docs/records/decisions/2026-12-18-nightly-whole-browser-run-on-main-29c6a102-5a6b-4c8f-b1b8-d9f65afd365f.md`.
  assert.doesNotMatch(read('checks'), /^  schedule:/m);
  assert.match(read('e2e'), /^  schedule:/m);
  assert.match(read('e2e'), /--event="\$\{EVENT_NAME\/schedule\/workflow_dispatch\}"/);
  const checks = read('checks');
  assert.match(checks, /PUSH_BEFORE: \$\{\{ github\.event\.before \}\}/);
  const group = checks.split('\n').find((line) => line.startsWith('  group:'));
  assert.match(group, /github\.event_name == 'workflow_dispatch'/);
  assert.match(group, /'full'? \|\|.*'change' \}\}$/);
  // The browser suite runs only on dispatch, never cancelled; a dispatch that plans
  // from a named base gets its own group, so it never replaces a whole run waiting on the same ref.
  const e2eGroup = read('e2e').split('\n').find((line) => line.startsWith('  group:'));
  assert.match(e2eGroup, /inputs\.plan_from \|\| 'whole'/);
});

test('browser execution inputs promote only browser evidence, while shared routing remains exhaustive', () => {
  for (const file of ['scripts/data/playwright-file-durations.json', 'scripts/ci/run-playwright-ci.mjs']) {
    const plan=buildImpactPlan({files:[file]});
    assert.equal(plan.full,false);
    assert.equal(plan.lanes.e2e.mode,'full');
    assert.equal(plan.lanes.mcp.mode,'skip');
    assert.notEqual(plan.lanes.unit.mode,'full');
    assert.ok(!plan.lanes.gates.commands.includes('pnpm lint'));
    assert.ok(plan.lanes.gates.commands.includes('node --test scripts/ci/run-playwright-ci.test.mjs'));
  }
  assert.equal(buildImpactPlan({files:['scripts/data/playwright-file-durations.json']}).lanes.unit.affected,false);
  for (const file of ['scripts/ci/classify-change.mjs','scripts/ci/run-ci-lane.mjs','.github/workflows/checks.yml']) {
    assert.equal(buildImpactPlan({files:[file]}).full,true);
  }
});

test('unit distribution keeps all full file sweeps and avoids setup for empty focused shards', () => {
  assert.equal(unitUsesAllShards({mode:'full'}),true);
  assert.equal(unitUsesAllShards({mode:'affected',affected:true}),true);
  assert.equal(unitUsesAllShards({mode:'focused',contract:'full'}),true);
  assert.equal(unitUsesAllShards({mode:'focused',contract:'focused',affected:false}),false);
  assert.equal(unitUsesAllShards({mode:'skip',contract:'skip',affected:false}),false);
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
  const mode = (options) => buildImpactPlan(options).lanes.perf.mode;
  assert.equal(mode({ files: ['src/shared/lib/open-vault/validation-protocol.ts'] }), 'affected');
  assert.equal(mode({ files: ['src/widgets/ontology-map/model/dome-view/dome-view.perf.test.ts'] }), 'affected');
  // The import graph decides, wherever the imported code lives.
  assert.equal(mode({ files: ['tests/helpers/work-clock.ts'] }), 'affected');
  // No measurement imports the MCP launcher: the server answers over stdio, and a contract starts it.
  assert.equal(mode({ files: ['mcp/src/index.js'] }), 'skip');
  assert.equal(mode({ files: ['app/[locale]/page.tsx'] }), 'skip');
  assert.equal(mode({ files: ['src/shared/lib/cn.test.ts'] }), 'skip');
  assert.equal(mode({ files: ['docs/DESIGN-SYSTEM.md'] }), 'skip');
  assert.equal(mode({ files: ['tests/contract/ci-gates/workflow-budgets.contract.test.ts'] }), 'skip');
  // A vanished module is in nobody's import graph, so `--changed` could not find its users.
  assert.equal(mode({ files: [], deletedFiles: ['src/shared/lib/open-vault/validation-protocol.ts'] }), 'full');
  // The Vitest configuration decides what the perf project is.
  assert.equal(mode({ files: ['vitest.config.ts'] }), 'full');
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

test('every push to main runs the browser suite in full, even over a reused reviewed tree', () => {
  const reused = reuseReviewedMainPlan(buildImpactPlan({ files: ['src/views/x/ui/view.tsx'] }), {
    skip: true, commit: 'a'.repeat(40), tree: 'b'.repeat(40), reviewedHead: 'c'.repeat(40), pullRequest: 7,
  }, { eventName: 'push', base: 'd'.repeat(40), head: 'a'.repeat(40) });
  assert.equal(reused.lanes.e2e.mode, 'skip');
  const after = fullBrowserAfterMerge(reused, { eventName: 'push' });
  assert.deepEqual(after.lanes.e2e, { mode: 'full', specs: [], unmappedPaths: [], staticExport: true, webSurface: true });
  assert.equal(after.lanes.unit.mode, 'skip', 'only the browser lane runs again');
  assert.doesNotThrow(() => validatePlan(after));
  const pr = buildImpactPlan({ files: ['src/views/x/ui/view.tsx'] });
  assert.equal(fullBrowserAfterMerge(pr, { eventName: 'pull_request' }), pr, 'a pull request keeps its narrow plan');
});

test('root dependencies plan the whole browser suite before merge', () => {
  for (const file of ['package.json', 'pnpm-lock.yaml', 'patches/three@0.185.1.patch']) {
    const plan = buildImpactPlan({ files: [file] });
    assert.equal(plan.lanes.e2e.mode, 'full', file);
    assert.equal(plan.lanes.e2e.staticExport, true, file);
    assert.equal(plan.lanes.e2e.webSurface, true, file);
  }
});

test('every plan audits vault paths, because a move anywhere can break one', () => {
  for (const files of [['scripts/landing/pr-land.mjs'], ['docs/FEATURES.md'], ['src/widgets/acp-chat-panel/ui/AcpPermissionCard.tsx']]) {
    assert.ok(buildImpactPlan({ files }).lanes.gates.commands.includes('pnpm vault:audit'), files[0]);
  }
  assert.deepEqual(reuseReviewedMainPlan(buildImpactPlan({ files: ['README.md'] }), {
    skip: true, commit: 'c'.repeat(40), tree: 'd'.repeat(40), reviewedHead: 'e'.repeat(40), pullRequest: 1,
  }, { eventName: 'push', base: 'b'.repeat(40), head: 'c'.repeat(40) }).lanes.gates.commands, [], 'a reused tree runs nothing again');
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

test('a push reuses the verdict of a run that passed every job on its exact tree, and nothing else does', () => {
  const head = 'a'.repeat(40); const tree = 'b'.repeat(40);
  const plan = decide({ base: 'c'.repeat(40), head, files: ['src/shared/lib/cn.ts'], eventName: 'push' });
  const reused = reuseTreeVerdict(plan, { eventName: 'push', run: '48744851600', head, tree });
  const decoded = decodePlan(encodeLanePlan(reused));
  assert.equal(decoded.full, false);
  assert.equal(decoded.lanes.gates.run, false);
  for (const lane of ['unit', 'perf', 'mcp', 'e2e']) assert.equal(decoded.lanes[lane].mode, 'skip', lane);
  assert.deepEqual(decoded.reusedFrom, { run: 48744851600, commit: head, tree });
  assert.match(decoded.reason, /Checks run 48744851600 passed every job on this exact tree/);
  assert.equal(needsMcpProgram(decoded), false, 'a reused tree builds no MCP program');
  assert.equal(programSizePlanned(decoded), false, 'a reused tree measures no program');
  for (const lane of ['gates', 'unit', 'perf', 'mcp']) assert.deepEqual(commandsForLane({ lane, plan: decoded, eventName: 'push' }), [], lane);
  assert.equal(plan.lanes.unit.mode, 'affected', 'reuse must not mutate the fallback plan');
  for (const options of [
    { eventName: 'pull_request', run: '1', head, tree }, { eventName: 'schedule', run: '1', head, tree },
    { eventName: 'push', run: '', head, tree }, { eventName: 'push', run: '0', head, tree },
    { eventName: 'push', run: '1e3', head, tree }, { eventName: 'push', run: '1', head: null, tree },
    { eventName: 'push', run: '1', head, tree: 'short' },
  ]) assert.equal(reuseTreeVerdict(plan, options), plan, JSON.stringify(options));
  assert.throws(() => validatePlan({ ...reused, reusedFrom: { run: 0, commit: head, tree } }), /provenance/);
  assert.throws(() => validatePlan({ ...reused, lanes: plan.lanes }), /unverified lane work/);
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
  for (const command of PACKAGE_SCRIPT_CHECKS.filter((command) => !command.includes('vitest'))) {
    assert.ok(plan.lanes.gates.commands.includes(command), command);
  }
  assert.ok(plan.lanes.unit.contractFiles.includes('tests/contract/ci-gates/node-test-reachability.contract.test.ts'));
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
  assert.equal(buildImpactPlan({ files: ['scripts/lib/ci/focused-check-suggestions.mjs'] }).full, true, 'the advisor itself stays planner surface');
});

test('one job builds the MCP program, and only when a lane starts it', () => {
  assert.equal(needsMcpProgram(buildImpactPlan({ files: ['README.md'] })), true, 'the standing vault audit asks the program');
  assert.equal(needsMcpProgram(buildImpactPlan({ files: [], forceFull: true })), true);
  const idle = reuseTreeVerdict(buildImpactPlan({ files: ['README.md'] }), { eventName: 'push', run: '7', head: 'a'.repeat(40), tree: 'b'.repeat(40) });
  assert.equal(needsMcpProgram(idle), false);
});

test('a change reaching a test that lays the map out through the program asks for it; a layout crate change reruns them all', () => {
  const layoutTests = new Set(['src/widgets/ontology-map/flat-graph/flat-graph.test.ts']);
  const crate = ['src-tauri/crates/map-layout/src/fit.rs'];
  assert.deepEqual(layoutProgramUse({ paths: crate, reached: [], layoutTests }), { rerun: true, needed: true });
  assert.deepEqual(layoutProgramUse({ paths: ['src-tauri/crates/site-data/src/layout.rs'], reached: [], layoutTests }), { rerun: true, needed: true });
  assert.deepEqual(
    layoutProgramUse({ paths: ['src/shared/ui/button.tsx'], reached: [...layoutTests, 'src/shared/ui/button.test.tsx'], layoutTests }),
    { rerun: false, needed: true },
  );
  assert.deepEqual(
    layoutProgramUse({ paths: ['src-tauri/crates/vault-index/src/lib.rs', 'src/shared/ui/button.tsx'], reached: ['src/shared/ui/button.test.tsx'], layoutTests }),
    { rerun: false, needed: false },
  );
  assert.deepEqual(layoutProgramUse({ paths: crate, reached: [], layoutTests: new Set() }), { rerun: false, needed: false }, 'no test lays out yet');

  // The planner agrees with the import graph of this checkout, whichever files reach the client today.
  const any = readTestReach().testsReaching([LAYOUT_PROGRAM_CLIENT]).unit.length > 0;
  const unit = buildImpactPlan({ files: crate }).lanes.unit;
  assert.equal(unit.needsLayoutProgram, any);
  assert.equal(unit.extraCommands.includes(LAYOUT_PROGRAM_SWEEP), any);
  assert.equal(buildImpactPlan({ files: [], forceFull: true }).lanes.unit.needsLayoutProgram, any);
  const reach = readTestReach().testsReaching([LAYOUT_PROGRAM_CLIENT, SOURCE_TEXT_CLIENT]);
  for (const files of [['README.md'], ['src/views/download/model/macos-release.generated.ts'], ['docs/ontology/.generated/index.json']]) {
    const planned = buildImpactPlan({ files }).lanes.unit;
    assert.equal(planned.needsLayoutProgram, planned.contractFiles.some((file) => reach.contract.includes(file)), `${files}: a contract that starts the program gets it`);
  }
  const [textOnly] = reach.unit.filter((file) => !readTestReach().testsReaching([LAYOUT_PROGRAM_CLIENT]).unit.includes(file));
  assert.ok(textOnly, 'a unit file reaches the program by its text client alone');
  assert.equal(buildImpactPlan({ files: [textOnly] }).lanes.unit.needsLayoutProgram, true, textOnly);
  const idle = reuseTreeVerdict(buildImpactPlan({ files: crate }), { eventName: 'push', run: '7', head: 'a'.repeat(40), tree: 'b'.repeat(40) });
  assert.equal(idle.lanes.unit.needsLayoutProgram, false, 'a reused tree builds no layout program');
});

test('each lane whose tests reach the layout program asks for it', () => {
  const full = lanesNeedingLayoutProgram(buildImpactPlan({ files: [], forceFull: true }));
  assert.deepEqual(full, { gates: true, unit: true, perf: true });
  assert.equal(lanesNeedingLayoutProgram(buildImpactPlan({ files: ['README.md'] })).unit, true, 'the standing contracts read notes through it');
  const measured = readTestReach().testsReaching([LAYOUT_PROGRAM_CLIENT]).perf;
  assert.ok(measured.length > 0);
  assert.equal(lanesNeedingLayoutProgram(buildImpactPlan({ files: [measured[0]] })).perf, true);
});

test('a gate that runs a Node test file or the vault validator gets the site-data program', () => {
  const scripts = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).scripts;
  // Through two scripts, after a flag, through the focused wrapper, by path; and gates that run none.
  for (const command of ['pnpm agents:check', 'pnpm test:ui:audit', 'pnpm test:mcp:docs', 'pnpm vault:validate', 'pnpm exec node --test scripts/perf/meaning-quality.test.mjs']) {
    assert.equal(gateRunsSiteData(command, scripts), true, command);
  }
  for (const command of ['pnpm vault:audit', 'pnpm typecheck', `pnpm exec eslint --max-warnings 0 --no-warn-ignored ${VAULT_VALIDATOR_CLIENT}`]) {
    assert.equal(gateRunsSiteData(command, scripts), false, command);
  }

  // Every gate a change can plan whose Node files import a module that starts the program asks for
  // it, followed through package scripts and globs. A test that reaches one by a joined path, as
  // the skill tests do, imports none: the predicate, not this sweep, covers it.
  const ranByNode = (text, seen = new Set()) => text.split(/&&|\|\||[;|]/).flatMap((part) => {
    const words = part.trim().replace(/^pnpm exec /, '').split(/\s+/);
    if (words[0] === 'pnpm') {
      const name = words[words[1] === 'run' ? 2 : 1];
      return typeof scripts[name] === 'string' && !seen.has(name) && seen.add(name) ? ranByNode(scripts[name], seen) : [];
    }
    if (words[0] !== 'node') return [];
    return words.filter((word) => /\.m?js$/.test(word)).flatMap((file) => (file.includes('*') ? globSync(file) : [file]));
  });
  const starters = [LAYOUT_PROGRAM_CLIENT, SOURCE_TEXT_CLIENT, VAULT_VALIDATOR_CLIENT];
  const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
  const gates = new Set([...FULL_LANE_COMMANDS.gates, ...suggestFocusedChecks(tracked).commands.map(({ command }) => command)]
    .filter((command) => commandLane(command) === 'gates'));
  const starting = [...gates].filter((command) => {
    const loaded = importClosure(ranByNode(command));
    return starters.some((starter) => loaded.has(starter));
  });
  for (const known of ['pnpm test:desktop:check', 'pnpm vault:validate']) assert.ok(starting.includes(known), `the sweep misses ${known}`);
  assert.deepEqual(starting.filter((command) => !gateRunsSiteData(command, scripts)), [], 'a gate starts the program but is planned without it');

  // The agent settings and a skill script plan the skill tests, which ask the faked app for a
  // folder's figures; a faked-app module, a vault note and the validator plan its tests or a run.
  for (const files of [['.claude/settings.json'], ['.claude/skills/ontology-field-trial/scripts/map-area-request.mjs'], ['scripts/design/look/native-stubs.mjs'], ['docs/ontology/README.md'], [VAULT_VALIDATOR_CLIENT]]) {
    assert.equal(lanesNeedingLayoutProgram(buildImpactPlan({ files })).gates, true, files[0]);
  }
  assert.equal(lanesNeedingLayoutProgram(buildImpactPlan({ files: ['src/shared/ui/routing/link.tsx'] })).gates, false, 'lint and types start nothing');
});

test('a plan whose unit verdict hides a layout program need, or asks for one with nothing to run, is refused', () => {
  const plan = buildImpactPlan({ files: ['README.md'] });
  const without = structuredClone(plan);
  delete without.lanes.unit.needsLayoutProgram;
  assert.throws(() => validatePlan(without), /unit verdict/);
  const skip = buildImpactPlan({ files: [] });
  assert.equal(skip.lanes.unit.mode, 'skip');
  assert.throws(() => validatePlan({ ...skip, lanes: { ...skip.lanes, unit: { ...skip.lanes.unit, needsLayoutProgram: true } } }), /unit skip contains work/);
});

test('the layout sweep joins the affected run as one related sweep and is split over every shard', () => {
  const plan = buildImpactPlan({ files: ['README.md'] });
  plan.lanes.unit = { ...plan.lanes.unit, mode: 'focused', extraCommands: [LAYOUT_PROGRAM_SWEEP], needsLayoutProgram: true };
  const commands = commandsForLane({ lane: 'unit', plan, base: 'a'.repeat(40), shard: '2/3' });
  assert.ok(commands.some((command) => command.startsWith(LAYOUT_PROGRAM_SWEEP) && command.includes('--shard=2/3')), commands.join('\n'));
  plan.lanes.unit = { ...plan.lanes.unit, mode: 'affected', affected: true };
  const joined = commandsForLane({ lane: 'unit', plan, base: 'a'.repeat(40), shard: '1/3' });
  assert.ok(joined.some((command) => command.startsWith('node scripts/ci/vitest-related-changed.mjs') && command.includes(LAYOUT_PROGRAM_CLIENT)), joined.join('\n'));
  assert.ok(!joined.some((command) => command.startsWith(LAYOUT_PROGRAM_SWEEP)), 'the sweep ran twice');
});

test('every lane that lays the map out takes the layout program from one job by the names the planner and the client use', () => {
  const read = (name) => readFileSync(new URL(`../../.github/workflows/${name}.yml`, import.meta.url), 'utf8');
  const job = (text, key) => {
    const start = text.indexOf(`\n  ${key}:\n`);
    assert.ok(start >= 0, `no ${key} job`);
    const next = text.slice(start + 1).search(/\n {2}[A-Za-z][\w-]*:\n/);
    return text.slice(start, next < 0 ? text.length : start + 1 + next);
  };
  const step = (text, name) => {
    const at = text.indexOf(`      - name: ${name}\n`);
    assert.ok(at >= 0, `no step ${name}`);
    const next = text.indexOf('\n      - ', at + 1);
    return text.slice(at, next < 0 ? text.length : next);
  };
  const program = 'src-tauri/target/release/site-data';
  const checks = read('checks');
  for (const name of ['layout_program', 'gates_needs_layout_program', 'unit_needs_layout_program', 'perf_needs_layout_program']) {
    assert.ok(job(checks, 'plan').includes(`      ${name}: \${{ steps.impact.outputs.${name} }}\n`), name);
  }

  const builder = job(checks, 'layout-program');
  assert.match(builder, /^ {4}name: Layout program$/m);
  assert.match(builder, /USED: \$\{\{ needs\.plan\.outputs\.layout_program == 'true' \}\}/);
  // Dating the program after the lane's checkout is sound only while the key names every input.
  assert.match(step(builder, 'Name what the program is built from'), /node scripts\/packaging\/build-site-data\.mjs --inputs-digest/);
  const restore = step(builder, 'Restore the built layout program');
  assert.match(restore, /key: site-data-\$\{\{ runner\.os \}\}-\$\{\{ runner\.arch \}\}-\$\{\{ steps\.inputs\.outputs\.digest \}\}$/m);
  assert.doesNotMatch(restore, /restore-keys/, 'a near key would hand the lane a program of other sources');
  assert.match(step(builder, 'Save the built layout program'), /if: env\.SAVE == 'true' &&/);
  const upload = step(builder, 'Hand the layout program to the lanes');
  assert.match(upload, /name: layout-program$/m);
  assert.match(upload, new RegExp(`path: ${program}$`, 'm'));

  const runs = {
    gates: 'Run planned type, lint, and documentation gates',
    unit: 'Run affected unit and contract evidence',
    perf: 'Run the performance ratios on their own runner',
  };
  for (const [key, run] of Object.entries(runs)) {
    const lane = job(checks, key);
    assert.ok(lane.includes(`NEED_LAYOUT: \${{ needs.plan.outputs.${key}_needs_layout_program }}`), key);
    assert.match(step(lane, 'Wait for the layout program'), /--artifact=layout-program --job="Layout program"/);
    assert.match(step(lane, 'Download the layout program'), /name: layout-program\n {10}path: src-tauri\/target\/release$/m);
    assert.match(step(lane, 'Make the layout program runnable after the checkout'), new RegExp(`chmod \\+x ${program} && touch ${program}`));
    const order = ['Checkout', 'Wait for the layout program', 'Download the layout program', 'Make the layout program runnable after the checkout', run]
      .map((name) => lane.indexOf(`      - name: ${name}`));
    assert.ok(order.every((at) => at >= 0), key);
    assert.deepEqual(order, [...order].sort((a, b) => a - b), `${key}: the program is dated before the checkout writes its sources`);
    const cache = lane.indexOf('      - name: Cache Rust build\n');
    assert.ok(cache < order[2], `${key}: restoring the Rust cache after the download takes the program away`);
  }
  assert.equal(program, siteDataProgramPath('.', 'linux').replaceAll('\\', '/'), 'the client looks for the program elsewhere');

  // The built-folder specs land on the map through the faked runtime, so that surface takes the
  // same program the shards take.
  const surfaces = job(read('e2e'), 'surfaces');
  assert.match(surfaces, /^ {4}needs: \[changes, build, site-data\]$/m);
  assert.match(step(surfaces, 'Download the source text program'), /if: env\.STATIC == 'true'[\s\S]*name: site-data-macos/);
});
