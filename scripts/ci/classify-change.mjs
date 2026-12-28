#!/usr/bin/env node
/**
 * Builds one fail-closed CI impact plan from a Git diff. Pull requests and main's own runs pay for
 * affected evidence, and a run of main whose tree already passed every Checks job reuses that verdict;
 * a manual run, a dependency and a path nobody placed run every lane. A change to this planner runs
 * every gate and MCP check, one to the test configuration every test. `machinesFor` says how many
 * machines the plan takes.
 * The browser lane runs the mapped specs plus the merge smoke set (`merge-smoke-specs.mjs`), and the
 * full suite only when this planner, the browser executor or a root dependency changed.
 * `checks:changed` stays the path -> check authority; the import graph says which test projects a
 * change reaches.
 */

import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { nearTests } from './near-tests.mjs';
import { MAIN_EVENT, comparableBranch, lastGreenCommit } from './plan-base.mjs';
import { readDurations } from './vitest-weights.mjs';
import { knownAgainst } from '../lib/ci/known-against-base.mjs';
import { importClosure, readTestReach } from '../lib/import-graph/test-reach.mjs';
import { filesNamedBy, packageScriptFiles } from '../lib/ci/package-script-files.mjs';
import { needsNoCargo } from '../lib/ci/source-rules-command.mjs';
import { CATALOGUE_CHECK_COMMAND, RUST_LINT_COMMAND, RUST_PLAN_RULES_COMMAND, WINDOWS_RUST_LINT_COMMAND, isRustCrateTestCommand } from '../lib/check-rules/desktop.mjs';

import { PLANNED_PATHS } from '../lib/check-rules/ci.mjs';

import {
  CI_PLANNER_SURFACE_PATTERNS,
  BROWSER_EXECUTION_SURFACE_PATTERNS,
  normalizeChangedPath,
  shellPath,
  suggestFocusedChecks,
  testConfigFiles,
} from '../lib/ci/focused-check-suggestions.mjs';

/**
 * Rule 135 of `scripts/lib/check-rules/mcp.mjs`: the release MCP program within its size ceiling. Its
 * fat-LTO build is a machine's work for a fault seldom made, so only an exhaustive run asks it, and a
 * release needs one on its commit (`check-release-full-checks.mjs`).
 */
export const PROGRAM_SIZE_COMMAND = 'cargo build --release --locked -p mcp-server --manifest-path src-tauri/Cargo.toml --config src-tauri/crates/mcp-server/release-size.toml && pnpm mcp:program-size:check';

/** Gates that read the Rust workspace with `cargo metadata`, beside each other (`CONCURRENT_COMMANDS`). */
const CARGO_METADATA_GATES = ['pnpm licenses:check', 'pnpm notice:check'];

/**
 * Whether one of `commands` starts cargo, so its machine installs the toolchain and restores the Rust
 * cache first. `pnpm mcp:differential:build` starts none there: the machine is handed that program, and
 * the programs of the tests that only read source (`needsNoCargo`).
 */
export function usesCargo(commands) {
  return commands.some((command) => !needsNoCargo(command) && (CARGO_METADATA_GATES.includes(command) ||
    command.split('&&').some((part) => /^\s*cargo /.test(part))));
}

export const FULL_LANE_COMMANDS = Object.freeze({
  gates: Object.freeze([
    'pnpm typecheck',
    'pnpm lint',
    'pnpm check:tokens',
    'pnpm test:check:tokens',
    'pnpm test:i18n:messages',
    // The MCP lane's `test:mcp:unit` runs every MCP unit test, so its single-file wrappers are not
    // listed here.
    'pnpm package:check',
    'pnpm licenses:check',
    'pnpm notice:check',
    'pnpm test:vault:migrate',
    'pnpm test:guide-examples',
    'pnpm agents:check',
    'pnpm vault:audit',
    'pnpm vault:validate',
    'pnpm test:claude:hooks',
    'pnpm test:pr:land',
    'pnpm test:review:facts && pnpm test:brief:new',
    'pnpm test:fail-first',
    'pnpm test:decisions',
    'pnpm test:records',
    'pnpm test:harness:tokens',
    'pnpm test:harness:bar',
    'pnpm test:web-scripts',
    'pnpm test:e2e:sleeps && pnpm e2e:sleeps:check',
    'pnpm test:changelog',
    'pnpm changelog:check',
    'pnpm dev-checks:check',
    'pnpm test:dev-checks',
    'pnpm test:checks:changed',
    'pnpm test:checks:proof',
    'pnpm test:ci:impact',
    // The declared check programs file (`.github/check-programs.yml`) matches its inputs.
    'pnpm ci:programs:check',
    'node --test scripts/ci/run-playwright-ci.test.mjs',
    'node --test scripts/ci/vitest-shard-sequencer.test.mjs',
    'node --test scripts/ci/prepush.test.mjs scripts/ci/prepush-times-record.test.mjs scripts/lib/prepush/push-times-record.test.mjs',
    'pnpm test:source:language',
    'pnpm test:docs:language',
    'pnpm test:docs:checks',
    'pnpm test:benchmark',
    'pnpm test:ui:audit',
    'pnpm test:walk',
    'pnpm test:vault:validate',
    'pnpm test:vault:audit',
    'pnpm test:vault:freshness',
    'pnpm test:dogfood:args',
    'pnpm test:dogfood:status',
    'pnpm test:dogfood:script-refs',
    'pnpm dogfood:test',
    'pnpm test:desktop:check',
    'pnpm docs-vault:check',
    'pnpm test:design:tokens',
    'pnpm test:docs-vault',
    // The committed connector catalogue and the generator's own translation tests. Same shape as
    // every other generate-and-diff snapshot in this lane: a hand edit cannot ship.
    'pnpm mcp:catalogue:check',
    'pnpm design:toc:check',
    'pnpm docs:language',
    'pnpm source:language',
    'pnpm docs:comment-refs',
    'pnpm docs:links',
    'pnpm docs:meta',
    'pnpm architecture:check',
    // A full plan can carry Rust too, so the files the app writes, its operations and its module
    // graph are held here as they are in a plan of the changed paths.
    'cargo test --manifest-path src-tauri/Cargo.toml -p source-rules --test app_files_inventory --test structure_rules',
    'pnpm test:catalogue',
    'pnpm docs:move -- --check',
  ]),
  unit: Object.freeze(['pnpm knip', 'pnpm test:run']),
  mcp: Object.freeze([
    'pnpm test:mcp:unit',
    'pnpm test:mcp:rpc',
    // The goldens need the program that reads the pinned clock and UID seed; the planted test
    // proves the harness can still fail before the corpus is compared with the goldens.
    'pnpm mcp:differential:build && pnpm test:mcp:differential && pnpm mcp:differential',
    'pnpm docs:surface:check',
    // The ecosystem channel's own agreement: the bundle ships the server's
    // declared files, the image's ownership label repeats the registry name, and
    // the release uploads the exact artifact the registry entry points at.
    'pnpm test:mcp:bundle',
    'pnpm dogfood:release-gate',
    // A new module reachable from the server must also be in mcp/package.json#files.
    'node scripts/packaging/check-package-contracts.mjs',
  ]),
});

const GENERATED = [
  /^public\/docs-vault\//,
  /^src\/entities\/docs-vault\/data\//,
];

// One source of truth with the advisor's own planner rule: a hand-copied pair disagrees.
const PLANNER_SURFACE = CI_PLANNER_SURFACE_PATTERNS;

/**
 * A check rule maps paths to commands; editing one runs the advisor's own tests (`checks:changed`
 * selects them), not every lane, and the nightly full run still covers what a rule stops naming.
 */
const CHECK_RULE_PATH = /^scripts\/lib\/check-rules\//;

/**
 * What a `package.json` change confined to `scripts` entries runs beside the checks for the files
 * those scripts name: the command table, the script-reference and node-test reachability guards.
 */
export const PACKAGE_SCRIPT_CHECKS = Object.freeze([
  'pnpm dev-checks:check',
  'pnpm test:dev-checks',
  'pnpm test:checks:changed',
  'pnpm test:dogfood:script-refs',
  // A script body can decide which checks share an id in `.github/check-programs.yml`.
  'node --test scripts/ci/check-programs.test.mjs',
]);

/**
 * The script names whose entries differ, or `null` when anything outside `scripts` changed (a
 * dependency, `engines`, `pnpm`): that change can move every lane.
 */
export function packageScriptChange(before, after) {
  if (!before || !after || typeof before !== 'object' || typeof after !== 'object') return null;
  const { scripts: was = {}, ...wasRest } = before;
  const { scripts: is = {}, ...isRest } = after;
  if (!isDeepStrictEqual(wasRest, isRest)) return null;
  return { changed: unique([...Object.keys(was), ...Object.keys(is)]).filter((name) => was[name] !== is[name]).sort() };
}

const ROOT_ALL_LANE_INPUTS = [
  /^package\.json$/,
  /^pnpm-lock\.yaml$/,
  /^pnpm-workspace\.yaml$/,
  /^patches\//,
];

const ROOT_UNIT_FULL_INPUTS = [
  /^vite(?:st)?\.config\.ts$/,
  /^scripts\/ci\/vitest-(?:isolation|page-environment)\.mjs$/,
  /^vitest\.setup\.ts$/,
  /^tsconfig(?:\.[^/]+)?\.json$/,
];

const MCP_FULL_INPUTS = [
  /^mcp\/package\.json$/,
];

const PLAYWRIGHT_SPEC_PATH = /^tests\/e2e\/(?:[A-Za-z0-9_-][A-Za-z0-9._-]*\/)*[A-Za-z0-9_-][A-Za-z0-9._-]*\.spec\.ts$/;

/**
 * Browser inputs whose reach no mapping can name. Before merge they run the merge smoke set with
 * both separately protected surfaces, not the full suite; the nightly browser run covers the rest.
 */
const E2E_BROAD_INPUTS = [
  /^playwright\.config\.ts$/,
  // The Vite build of the app folder: its document and its config shape every screen it serves.
  /^(?:index\.html|vite\.config\.ts)$/,
  /^\.github\/actions\/setup-playwright\//,
  /^scripts\/(?:web\/serve-built-folder|ci\/run-with-retry)(?:\.test)?\.mjs$/,
  // Path aliases and compiler options the bundler reads.
  /^tsconfig(?:\.[^/]+)?\.json$/,
];

/**
 * The scripts `pnpm build` runs (and the install's `prepare`), followed through `pnpm <script>`, the
 * steps those run by path, and their imports, with the two configs that import build code. A change
 * to any of them can change the folders every browser job tests, so each is a broad browser input.
 */
export function browserBuildFiles(root = '.') {
  const started = packageScriptFiles(['build', 'build:unless-built', 'prepare'], root);
  return [...importClosure([...started, ...filesNamedBy(started, root), 'vite.config.ts', 'playwright.config.ts'], root)].sort();
}

let browserBuild;
const isBrowserBuildFile = (path) => (browserBuild ??= new Set(browserBuildFiles())).has(path);

const KNOWN_PATHS = PLANNED_PATHS;

const ROOT_VITEST_INPUTS = [
  /^(?:app|src)\//,
  // The app bundles the starter vault templates through `ontology-starter.ts`.
  /^templates\//,
  /^tests\/fixtures\//,
];

const BROWSER_INPUTS = [
  /*
   * Every non-test source file reaches the browser: a model or lib module (the starter writer, the
   * agent runtime) can break first run or sending as surely as a component, and affected Vitest
   * does not render either. An unmapped one runs the merge smoke set.
   */
  /^app\//,
  /^src\//,
  /^templates\//,
  /^messages\//,
  /^public\//,
  /^assets\//,
  /^(?:index\.html|playwright\.config\.ts|vite\.config\.ts)$/,
  /^tests\/e2e\//,
];

const STATIC_EXPORT_INPUTS = [
  /^playwright\.config\.ts$/,
  /^scripts\/web\/serve-built-folder\.mjs$/,
  /^tests\/e2e\/contextual-meaning-editor\.spec\.ts$/,
  /^src\/features\/ontology-change-review\//,
];

const WEB_SURFACE_INPUTS = [
  /^playwright\.config\.ts$/,
  /^messages\//,
  /^public\/(?!docs-vault\/)/,
  /^app\/(?:globals\.css|styles\/[^/]+\.css)/,
  /^src\/app\//,
  /^src\/views\/(?:download|first-run|root-entry)\//,
  /^src\/widgets\/gateway-chrome\//,
  /^src\/features\/first-run-starter\//,
  /^src\/shared\/(?:ui\/|lib\/(?:desktop-shell|tauri-))/,
  /^src-tauri\//,
  /^tests\/e2e\/web-surface-smoke\.spec\.ts$/,
];

const PLAYWRIGHT_PREFIX = 'pnpm exec playwright test ';

function matchesAny(path, patterns) {
  return patterns.some((pattern) => pattern.test(path));
}

function unique(values) {
  return [...new Set(values)];
}

function isGenerated(path) {
  return matchesAny(path, GENERATED);
}

function isSourceTest(path) {
  return /\.(?:test|spec)\.(?:[cm]?[jt]sx?)$/.test(path);
}

function isBrowserInput(path) {
  if (isGenerated(path)) return false;
  if (/^(?:app|src)\//.test(path) && isSourceTest(path)) return false;
  return matchesAny(path, BROWSER_INPUTS);
}

/**
 * Commands that need a Tauri toolchain, which no Linux lane has (no GTK/WebKitGTK headers).
 * `windows-beta-check.yml` lints Rust on Windows and macOS, so leaving them out here is routing,
 * not a skipped gate. A changed crate's `pnpm rust:test` row (`isRustCrateTestCommand`) is routed the
 * same way: `rust-impact.mjs` says which crates that workflow tests before a merge, and where.
 */
export const NATIVE_TOOLCHAIN_COMMANDS = Object.freeze([RUST_LINT_COMMAND, WINDOWS_RUST_LINT_COMMAND, RUST_PLAN_RULES_COMMAND, CATALOGUE_CHECK_COMMAND]);

export function commandLane(command) {
  if (command === PROGRAM_SIZE_COMMAND) return 'exhaustive';
  if (NATIVE_TOOLCHAIN_COMMANDS.includes(command) || isRustCrateTestCommand(command)) return 'native';
  if (command.startsWith(PLAYWRIGHT_PREFIX)) return 'e2e';
  if (
    command === 'pnpm knip' ||
    /^pnpm (?:exec )?vitest\b/.test(command) ||
    /^pnpm test:(?:run|contracts)\b/.test(command)
  ) {
    return 'unit';
  }
  if (
    /^pnpm test:mcp:(?:unit|dogfood|maintenance)(?::|$)/.test(command) ||
    command.startsWith('pnpm mcp:differential') ||
    command === 'pnpm docs:surface:check' ||
    /^pnpm exec node --test mcp\//.test(command)
  ) {
    return 'mcp';
  }
  return 'gates';
}

function playwrightSpecs(command) {
  if (!command.startsWith(PLAYWRIGHT_PREFIX)) return [];
  return command
    .slice(PLAYWRIGHT_PREFIX.length)
    .trim()
    .split(/\s+/)
    .filter((token) => PLAYWRIGHT_SPEC_PATH.test(token));
}

function vitestFileArguments(command) {
  const selection = /^pnpm exec vitest (?:run|related)\s+(.*)$/.exec(command);
  if (!selection || selection[1].includes('&&')) return [];
  return selection[1].split(/\s+/).filter((token) => token && !token.startsWith('-'));
}

/**
 * A Vitest row beside the sharded affected run, which already selects every suite importing a
 * changed file: `null` when it names nothing else, and a related sweep keeps its other sources.
 */
function besideAffected(command, changed) {
  const files = vitestFileArguments(command);
  const bare = (token) => token.replace(/^'(.*)'$/, '$1');
  const left = files.filter((token) => !changed.has(bare(token)));
  if (files.length === 0 || left.length === files.length) return command;
  if (left.length === 0) return null;
  return isRelatedSweep(command) ? command.split(' ').filter((token) => !changed.has(bare(token))).join(' ') : command;
}

/**
 * The whole-graph dead-code analyzer runs on a planned change only when its own scope or adapter
 * changed; otherwise it runs nightly with the rest of the full set.
 */
const KNIP_SELF_INPUTS = [/^scripts\/quality\/dead-code\//];

/**
 * Every change but regenerated output runs every contract test: most read the tree from disk, so
 * neither the import graph nor a kept list can name the changes each one judges. Every mode but
 * `skip` therefore includes them. The unit suites are the ones whose imports or disk reads reach it.
 */
function unitPlan({ paths, existingPaths, suggestions, full, known }) {
  if (full || paths.some((path) => matchesAny(path, ROOT_UNIT_FULL_INPUTS))) {
    return { mode: 'full', affected: false, knip: true, extraCommands: [] };
  }
  if (paths.every(isGenerated)) return { mode: 'skip', affected: false, knip: false, extraCommands: [] };

  const commands = suggestions.commands
    .filter((row) => commandLane(row.command) === 'unit' && !(row.paths.length > 0 && row.paths.every(isGenerated)))
    .map((row) => row.command);
  const knip = commands.includes('pnpm knip') && paths.some((path) => matchesAny(path, KNIP_SELF_INPUTS));
  const graphPaths = existingPaths.filter((path) => !isGenerated(path) && !matchesAny(path, ROOT_VITEST_INPUTS));
  const affected =
    paths.some((path) => !isGenerated(path) && matchesAny(path, ROOT_VITEST_INPUTS)) ||
    (graphPaths.length > 0 && readTestReach().forChange(known).testsReaching(graphPaths).unit.length > 0);
  const changed = new Set(paths);
  const extraCommands = unique(commands
    .filter((command) => command !== 'pnpm knip' && command !== 'pnpm test:contracts')
    .map((command) => (affected ? besideAffected(command, changed) : command))
    .filter(Boolean));
  return { mode: affected ? 'affected' : 'focused', affected, knip, extraCommands };
}

/**
 * The measurement lane: the Vitest `perf` project, on a runner of its own, because a ratio
 * measured beside other work pays unevenly. `affected` lets Vitest's `--changed` graph pick the
 * files; it is planned only when the import graph says a measurement reaches a changed file.
 * A deletion a measurement still reaches runs everything: `--changed` cannot see a vanished file.
 */
function perfPlan({ paths, existingPaths, deletedPaths, full }) {
  if (full || paths.some((path) => matchesAny(path, ROOT_UNIT_FULL_INPUTS))) return { mode: 'full' };
  const reach = readTestReach();
  const sources = (list) => list.filter((path) => !isGenerated(path));
  const stale = reach.testsReaching(sources(deletedPaths)).perf.filter((test) => !deletedPaths.includes(test));
  if (stale.length > 0) return { mode: 'full' };
  const relevant = reach.testsReaching(sources(existingPaths)).perf.length > 0;
  return { mode: relevant ? 'affected' : 'skip' };
}

/**
 * Drops a focused wrapper (`run-focused-node-test.mjs --test-name-pattern … <file>`) when another
 * planned script runs that whole file: every case the wrapper selects already runs there.
 */
export function withoutSubsetsOfWholeFiles(commands, scripts) {
  const body = (command) => scripts[/^pnpm ([a-z][a-z0-9:-]*)$/.exec(command)?.[1]] ?? '';
  const wholeFiles = new Set(commands
    .map((command) => /^node --test (\S+\.test\.mjs)$/.exec(body(command))?.[1])
    .filter(Boolean));
  return commands.filter((command) => {
    const focused = /^node scripts\/ci\/run-focused-node-test\.mjs --test-name-pattern "[^"]*" (\S+\.test\.mjs)$/.exec(body(command));
    return !focused || !wholeFiles.has(focused[1]);
  });
}

function mcpPlan({ suggestions, full, exhaustive }) {
  if (full) {
    return { mode: 'full', commands: [...FULL_LANE_COMMANDS.mcp, ...(exhaustive ? [PROGRAM_SIZE_COMMAND] : [])] };
  }
  let commands = unique(
    suggestions.commands
      .filter((row) => commandLane(row.command) === 'mcp')
      .map((row) => row.command),
  );
  if (commands.includes('pnpm test:mcp:unit')) {
    commands = commands.filter((command) => !/^pnpm exec node --test mcp\//.test(command));
  }
  const scripts = existsSync('package.json') ? JSON.parse(readFileSync('package.json', 'utf8')).scripts ?? {} : {};
  commands = withoutSubsetsOfWholeFiles(commands, scripts);
  return { mode: commands.length > 0 ? 'focused' : 'skip', commands };
}

function e2ePlan({ paths, suggestions, full, broadPaths = [] }) {
  if (full) {
    return {
      mode: 'full',
      specs: [],
      unmappedPaths: [],
      staticExport: true,
      webSurface: true,
    };
  }

  const rows = suggestions.commands.filter((row) => commandLane(row.command) === 'e2e');
  const broad = broadPaths.length > 0;
  const staticExport =
    broad ||
    paths.some((path) => matchesAny(path, STATIC_EXPORT_INPUTS)) ||
    rows.some((row) =>
      playwrightSpecs(row.command).includes('tests/e2e/contextual-meaning-editor.spec.ts'),
    );
  const webSurface =
    broad ||
    paths.some((path) => matchesAny(path, WEB_SURFACE_INPUTS)) ||
    rows.some((row) =>
      playwrightSpecs(row.command).includes('tests/e2e/web-surface-smoke.spec.ts'),
    );
  const delegated = new Set([
    ...(staticExport ? ['tests/e2e/contextual-meaning-editor.spec.ts'] : []),
    ...(webSurface ? ['tests/e2e/web-surface-smoke.spec.ts'] : []),
  ]);
  const specs = unique(rows.flatMap((row) => playwrightSpecs(row.command)))
    .filter((spec) => !delegated.has(spec))
    .sort();
  // A path counts as mapped only when a row sends it to a spec the shards run; one mapped only to
  // a separately protected surface job would otherwise leave every shard idle.
  const mappedPaths = new Set(rows
    .filter((row) => !row.additive && playwrightSpecs(row.command).some((spec) => !delegated.has(spec)))
    .flatMap((row) => row.paths));
  const browserInputs = paths.filter(isBrowserInput);
  const unmappedPaths = unique([...browserInputs.filter((path) => !mappedPaths.has(path)), ...broadPaths]);
  const mode = unmappedPaths.length > 0 ? 'smoke' : specs.length > 0 ? 'targeted' : 'skip';

  return { mode, specs, unmappedPaths, staticExport, webSurface };
}

function gatesPlan({ suggestions, full }) {
  if (full) {
    return { run: true, commands: [...FULL_LANE_COMMANDS.gates] };
  }
  const commands = unique(
    suggestions.commands
      .filter((row) => commandLane(row.command) === 'gates')
      .map((row) => row.command),
  );
  // The PO pilot sunset and decision-ledger diff are cheap standing checks, so
  // every comparable PR keeps this required lane alive even with no mapping.
  // `vault:audit` is standing too: a vault `path:` breaks when any file it names is moved or
  // deleted, and the rename-aware diff above names only a moved file's new path. It asks the
  // compiled MCP program's `validate_vault` for that drift and fails on nothing else, so
  // `vault:validate`, under a second, reads the notes' own errors: a changed rule can find one in a
  // vault nobody edited.
  return { run: true, commands: unique([...commands, 'pnpm vault:audit', 'pnpm vault:validate']) };
}

/** The suggestions for the files the changed scripts name, plus the package-script guards. */
function packageScriptSuggestions(existing, deleted, scriptFiles, known) {
  const suggestions = suggestFocusedChecks(
    unique([...existing.filter((path) => path !== 'package.json'), ...scriptFiles]),
    { deletedPaths: deleted, known },
  );
  const reason = 'package.json scripts changed';
  return {
    ...suggestions,
    commands: [
      ...suggestions.commands,
      ...PACKAGE_SCRIPT_CHECKS.map((command) => ({ command, reason, paths: ['package.json'] })),
      ...readTestReach().testsReaching(['package.json']).unit
        .map((test) => ({ command: `pnpm exec vitest run ${test}`, reason, paths: ['package.json'] })),
    ],
  };
}

/**
 * @param {{
 *   files?: string[], deletedFiles?: string[], forceFull?: boolean, fullReason?: string | null,
 *   packageScripts?: { changed: string[] } | null, known?: { editedParts: string[], sameProgram: string[] },
 * }} [options] `known` is what comparing with the base told of single paths (`knownAgainst`). `packageScripts` says `package.json` changed only in these `scripts` entries.
 */
export function buildImpactPlan({ files = [], deletedFiles = [], forceFull = false, fullReason = null, packageScripts = null, known } = {}) {
  const paths = unique([...files, ...deletedFiles].map(normalizeChangedPath).filter(Boolean));
  const existing = unique(files.map(normalizeChangedPath).filter(Boolean));
  const deleted = unique(deletedFiles.map(normalizeChangedPath).filter(Boolean));
  const unknownPaths = paths.filter((path) => !matchesAny(path, KNOWN_PATHS));
  const plannerChanged = paths.some((path) =>
    !isSourceTest(path) && matchesAny(path, PLANNER_SURFACE) && !CHECK_RULE_PATH.test(path));
  const scriptsOnly = packageScripts && existing.includes('package.json') ? packageScripts : null;
  const rootAllChanged = paths.some((path) =>
    matchesAny(path, ROOT_ALL_LANE_INPUTS) && !(scriptsOnly && path === 'package.json'));
  const full = forceFull || rootAllChanged || unknownPaths.length > 0;
  const scriptFiles = scriptsOnly ? packageScriptFiles(scriptsOnly.changed).filter((path) => existsSync(path)) : [];
  const suggestions = scriptsOnly
    ? packageScriptSuggestions(existing, deleted, scriptFiles, known)
    : suggestFocusedChecks(existing, { deletedPaths: deleted, known });
  const unit = unitPlan({
    paths,
    existingPaths: existing,
    suggestions,
    full,
    known,
  });
  const mcp = mcpPlan({
    suggestions,
    full: full || plannerChanged || paths.some((path) => matchesAny(path, MCP_FULL_INPUTS)),
    exhaustive: forceFull,
  });
  // The browser suite runs in full before merge only when the planner or the executor that splits
  // it changed: otherwise the change's own specs and the merge smoke set, and the nightly run the rest.
  // A dependency (a Vite or three.js bump, a patch) can move any screen, so it runs everything too.
  const e2eFull = forceFull || plannerChanged || rootAllChanged ||
    paths.some((path) => !isSourceTest(path) && matchesAny(path, BROWSER_EXECUTION_SURFACE_PATTERNS));
  const broadPaths = full
    ? paths.filter((path) => !matchesAny(path, KNOWN_PATHS))
    : [
      ...paths.filter((path) =>
        (!isSourceTest(path) && (matchesAny(path, E2E_BROAD_INPUTS) || isBrowserBuildFile(path))) ||
        (path.startsWith('tests/e2e/') && !PLAYWRIGHT_SPEC_PATH.test(path))),
      // A changed script the build runs can change every screen.
      ...(scriptFiles.some(isBrowserBuildFile) ? ['package.json'] : []),
    ];
  const e2e = e2ePlan({ paths, suggestions, full: e2eFull, broadPaths });
  const gates = gatesPlan({ suggestions, full: full || plannerChanged });
  const perf = perfPlan({ paths, existingPaths: existing, deletedPaths: deleted, full });

  return {
    version: 1,
    full,
    paths,
    ...(known ? { known } : {}),
    unknownPaths,
    reason: forceFull
      ? fullReason ?? 'no safe comparison or exhaustive event — all lanes'
      : plannerChanged
        ? 'CI impact authority changed — every gate and MCP check, and the tests that reach it'
        : rootAllChanged
          ? 'root dependency or package contract changed — exhaustive lanes'
          : unknownPaths.length > 0
            ? `unclassified paths fail closed: ${unknownPaths.slice(0, 3).join(', ')}`
            : scriptsOnly
              ? `package.json scripts changed (${scriptsOnly.changed.join(', ') || 'order only'}) — their checks only`
              : 'comparable change — affected evidence only',
    lanes: { gates, unit, perf, mcp, e2e },
  };
}

/**
 * @param {{
 *   base?: string | null,
 *   head?: string | null,
 *   files?: string[],
 *   deletedFiles?: string[],
 *   eventName?: string,
 * }} input
 */
export function decide({ base, head, files = [], deletedFiles = [], eventName = 'pull_request', packageScripts = null, known }) {
  // A merge group stacks pull requests on today's main, a tree nothing has built: it is exhaustive
  // by name, not by the `eventName !== 'pull_request'` fallthrough below.
  const mergeGroup = eventName === 'merge_group';
  // A manual run given a branch to compare with plans like a pull request against it.
  const comparedDispatch = eventName === 'workflow_dispatch' && Boolean(base);
  const forceFull = mergeGroup ||
    (!['pull_request', MAIN_EVENT].includes(eventName) && !comparedDispatch) || !base || (head && base === head);
  const fullReason = mergeGroup ? 'merge group: this combination has never been built — exhaustive lanes' : null;
  const plan = buildImpactPlan({ files, deletedFiles, forceFull, fullReason, packageScripts, known });
  return eventName === 'pull_request' && plan.lanes.unit.affected ? { ...plan, near: true } : plan;
}

/** Every lane idle, keeping the changed paths as evidence of what the reused verdict covered. */
function idleLanes() {
  const idle = buildImpactPlan();
  idle.lanes.gates = { ...idle.lanes.gates, run: false, commands: [] };
  return idle.lanes;
}

/**
 * A run of main whose tree an earlier run of main or the full set passed in every job (found by
 * `find-passing-run-of-tree.mjs`) runs no lane again.
 */
export function reuseTreeVerdict(plan, { eventName, run, head, tree } = {}) {
  const id = Number(run);
  if (eventName !== MAIN_EVENT || !/^[1-9]\d*$/.test(String(run ?? '')) || !Number.isSafeInteger(id) ||
      !/^[a-f0-9]{40}$/.test(head ?? '') || !/^[a-f0-9]{40}$/.test(tree ?? '') || plan.unknownPaths.length > 0) return plan;
  return {
    ...plan,
    full: false,
    reason: `Checks run ${id} passed every job on this exact tree — its verdict stands`,
    lanes: idleLanes(),
    reusedFrom: { run: id, commit: head, tree },
  };
}

/** A `vitest related` row is a file sweep like the affected run, so every shard takes a share. */
export function isRelatedSweep(command) {
  return /^pnpm exec vitest related /.test(command);
}

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trim();
}

function resolveBase(explicit, { fallback = true } = {}) {
  for (const ref of (fallback ? [explicit, 'origin/main', 'main'] : [explicit]).filter(Boolean)) {
    try {
      return git(['merge-base', 'HEAD', ref]);
    } catch {
      // Try the next comparable ref. The caller fails closed if none exists.
    }
  }
  return null;
}

/** How `package.json` changed since `base`, read from Git; `null` when unreadable. */
function scriptsOnlyChangeSince(base) {
  try {
    return packageScriptChange(JSON.parse(git(['show', `${base}:package.json`])), JSON.parse(readFileSync('package.json', 'utf8')));
  } catch {
    return null;
  }
}

/** The files `scripts/data/vitest-dom-files.json` moved into or out of jsdom: each runs as a changed test. */
function movedDomTests(base) {
  const list = 'scripts/data/vitest-dom-files.json';
  const read = (text) => new Set(JSON.parse(text).files);
  let was;
  // The base may be older than the list.
  try { was = read(git(['show', `${base}:${list}`])); } catch { return []; }
  const is = read(readFileSync(list, 'utf8'));
  return [...was.symmetricDifference(is)].filter((path) => existsSync(path));
}

/** The plan with `tests` added to its sweep: no change of theirs, so the graph of the changed files misses them. */
export function withMovedTests(plan, tests) {
  const { unit } = plan.lanes;
  if (tests.length === 0 || unit.mode === 'full') return plan;
  const command = `pnpm exec vitest related --run --passWithNoTests --exclude='tests/contract/**' ${tests.map(shellPath).join(' ')}`;
  return { ...plan, lanes: { ...plan.lanes, unit: { ...unit, extraCommands: [...unit.extraCommands, command] } } };
}

function changedFiles(base, filter) {
  if (!base) return [];
  // -z keeps a non-ASCII path verbatim; without it Git quotes and escapes it.
  const output = git(['diff', '--name-only', '-z', `--diff-filter=${filter}`, `${base}...HEAD`]);
  return output ? output.split('\0').filter(Boolean) : [];
}

export function encodePlan(plan) {
  return Buffer.from(JSON.stringify(plan), 'utf8').toString('base64url');
}

function requireStringArray(value, label) {
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string' || !item)) {
    throw new Error(`unsupported CI impact plan: ${label} must be nonblank strings`);
  }
}

export function validatePlan(plan) {
  const reject = (message) => {
    throw new Error(`unsupported CI impact plan: ${message}`);
  };
  if (!plan || typeof plan !== 'object' || plan.version !== 1 || !plan.lanes) {
    reject('version or lanes');
  }
  if (typeof plan.full !== 'boolean' || typeof plan.reason !== 'string' || !plan.reason) {
    reject('full verdict or reason');
  }
  requireStringArray(plan.paths, 'paths');
  requireStringArray(plan.unknownPaths, 'unknownPaths');

  const { gates, unit, perf, mcp, e2e } = plan.lanes;
  const reused = plan.reusedFrom;
  if (reused && !(Number.isSafeInteger(reused.run) && reused.run >= 1 &&
      ['commit', 'tree'].every((key) => /^[a-f0-9]{40}$/.test(reused[key] ?? '')))) {
    reject('reused tree provenance');
  }
  if (!gates || (gates.run !== true && !(reused && gates.run === false))) {
    reject('gates verdict');
  }
  requireStringArray(gates.commands, 'gates.commands');

  if (
    !unit ||
    !['skip', 'focused', 'affected', 'full'].includes(unit.mode) ||
    typeof unit.affected !== 'boolean' ||
    typeof unit.knip !== 'boolean'
  ) {
    reject('unit verdict');
  }
  requireStringArray(unit.extraCommands, 'unit.extraCommands');
  if (plan.testWeight !== undefined && !(Number.isFinite(plan.testWeight) && plan.testWeight >= 0)) reject('testWeight');
  if (unit.mode === 'skip' && (unit.affected || unit.knip || unit.extraCommands.length > 0)) {
    reject('unit skip contains work');
  }
  if (unit.mode === 'affected' && !unit.affected) reject('affected unit mode has no graph work');

  if (!perf || !['skip', 'affected', 'full'].includes(perf.mode)) reject('perf verdict');

  if (!mcp || !['skip', 'focused', 'full'].includes(mcp.mode)) reject('MCP verdict');
  requireStringArray(mcp.commands, 'mcp.commands');
  if ((mcp.mode === 'skip') !== (mcp.commands.length === 0)) reject('MCP mode/command mismatch');

  if (
    !e2e ||
    !['skip', 'targeted', 'smoke', 'full'].includes(e2e.mode) ||
    typeof e2e.staticExport !== 'boolean' ||
    typeof e2e.webSurface !== 'boolean'
  ) {
    reject('Playwright verdict');
  }
  requireStringArray(e2e.specs, 'e2e.specs');
  requireStringArray(e2e.unmappedPaths, 'e2e.unmappedPaths');
  if (e2e.specs.some((path) => !/^tests\/e2e\/(?:[A-Za-z0-9_-][A-Za-z0-9._-]*\/)*[A-Za-z0-9._-]+\.spec\.ts$/.test(path))) {
    reject('unsafe Playwright spec');
  }
  if (e2e.mode === 'targeted' && (e2e.specs.length === 0 || e2e.unmappedPaths.length > 0)) {
    reject('targeted Playwright mode is incomplete');
  }
  if (e2e.mode === 'smoke' && e2e.unmappedPaths.length === 0) {
    reject('smoke Playwright mode has no fail-closed path');
  }
  if (e2e.mode === 'skip' && (e2e.specs.length > 0 || e2e.unmappedPaths.length > 0)) {
    reject('Playwright skip contains suite work');
  }

  if (reused && (plan.full || gates.run || gates.commands.length || unit.mode !== 'skip' ||
      perf.mode !== 'skip' || mcp.mode !== 'skip' || e2e.mode !== 'skip' || e2e.staticExport || e2e.webSurface)) {
    reject('reused tree contains unverified lane work');
  }

  if (
    plan.full &&
    (gates.commands.length === 0 ||
      unit.mode !== 'full' ||
      perf.mode !== 'full' ||
      mcp.mode !== 'full' ||
      !['full', 'smoke'].includes(e2e.mode) ||
      !e2e.staticExport ||
      !e2e.webSurface)
  ) {
    reject('global full verdict contains a narrowed lane');
  }
  if (!plan.full && plan.unknownPaths.length > 0) reject('unknown paths did not fail closed');
  return plan;
}

/**
 * The plan handed to every lane through one environment variable. Lanes read only the lane
 * verdicts, and Linux caps a single environment string at 128 KiB, so the changed-path list
 * (99 % of a 3,469-file plan) stays with the planner's log, and the seconds of the tests those paths
 * reach go in its place.
 */
export function encodeLanePlan(plan) {
  return encodePlan({ ...plan, paths: [], known: undefined, testWeight: testWeight(plan) });
}

export function decodePlan(encoded) {
  if (!encoded) throw new Error('CI impact plan is missing');
  const plan = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
  return validatePlan(plan);
}

/**
 * Work is counted in the seconds the test weights measure. Five thirds of the suite that ran with no lane
 * beside them did 2.5 of those a second together, each between 1.8 and 3.6 (24 Dec 2026, runs
 * 51599705608, 51595855937 and 51600001192).
 */
const TESTS_AT_ONCE = 2.5;
/**
 * What a second of a lane's command, timed in a lane of its own, takes from the tests beside it. In the
 * last two of those runs a machine with the gates was busy 571 s longer over both runs than the third
 * machine with the tests alone, for 870 s of commands: 0.66 of a machine. The MCP lane was 254 s longer
 * for 230 s of mostly Rust builds: a whole machine, as the measurements take, which run alone.
 */
const LANE_SHARE = Object.freeze({ gates: 0.66 * TESTS_AT_ONCE, mcp: TESTS_AT_ONCE, perf: TESTS_AT_ONCE });
/** A plan whose whole work takes one machine at most this long stays on it: a second would raise what a small change costs. */
const ONE_MACHINE_SECONDS = 300;
/** From a job's start to its first check: the mean of the six machines of the last two runs. */
const PREPARE_SECONDS = 55;
/** The wait a further machine saves for each second of its preparing: at 1.5 nearly every test takes a fourth, about 1.6 min less for 0.9 machine min. */
const WAIT_SAVED_PER_SECOND = 1.5;

/**
 * The seconds of the long commands in lanes of their own (run 51599705608; the gates still ran beside
 * each other there). The other 55 average 1.7 s. The comparison with the goldens took 105 s there with
 * the build of its program, which a machine is now handed; the build was 64% of that command in four
 * runs of 24 December 2026 (51630701521, 51628728134, 51627026422, 51624945110), so 38 s are left.
 * The structure tests run from a handed program too: 16 s was their running time without optimisation in
 * three runs of the same day (51639086008, 51638832173, 51637518916); compiling them took 32 to 38 s.
 */
export const COMMAND_SECONDS = Object.freeze({
  'pnpm lint': 133,
  [PROGRAM_SIZE_COMMAND]: 117,
  'pnpm mcp:differential:build && pnpm test:mcp:differential && pnpm mcp:differential': 38,
  'cargo test --manifest-path src-tauri/Cargo.toml -p source-rules --test app_files_inventory --test structure_rules': 16,
  'pnpm test:perf': 38,
  'pnpm test:desktop:check': 33,
  'pnpm typecheck': 32,
  'pnpm test:claude:hooks': 26,
  'pnpm knip': 25,
  'pnpm test:harness:bar': 12,
  'pnpm notice:check': 11,
  'pnpm licenses:check': 10,
  'pnpm test:pr:land': 10,
  'pnpm test:fail-first': 9,
});
const OTHER_COMMAND_SECONDS = 2;

/** The unit tests the plan's changed files start. */
function startedTests({ paths, known, near }) {
  const change = readTestReach().forChange(known);
  return near ? nearTests(paths, change.unseenSources(paths)).near : change.testsReaching(paths).unit;
}

/** The measured seconds of the plan's unit and contract tests. */
function testWeight(plan) {
  const { unit } = plan.lanes;
  if (unit.mode === 'skip') return 0;
  const weights = Object.entries(readDurations());
  // Vitest answers a file its configuration is loaded from with every test.
  const everyTest = unit.mode === 'full' || plan.paths.some((path) => testConfigFiles().has(path));
  const reached = everyTest ? null : new Set(startedTests(plan));
  return weights.reduce((sum, [key, weight]) => {
    const path = key.slice(key.indexOf(':') + 1);
    return reached === null || path.startsWith('tests/contract/') || reached.has(path) ? sum + weight : sum;
  }, 0);
}

/** What each of `count` machines has to do besides its tests. The measurements run alone, so they take the whole machine. */
export function commandLoads(plan, count) {
  const { gates, unit, mcp, perf } = plan.lanes;
  const seconds = (commands = []) => commands.reduce((sum, command) => sum + (COMMAND_SECONDS[command] ?? OTHER_COMMAND_SECONDS), 0);
  const load = {
    gates: seconds([...gates.commands, ...(unit.knip ? ['pnpm knip'] : [])]) * LANE_SHARE.gates,
    mcp: seconds(mcp.commands) * LANE_SHARE.mcp,
    perf: perf.mode === 'skip' ? 0 : COMMAND_SECONDS['pnpm test:perf'] * LANE_SHARE.perf,
    unit: 0,
  };
  return Array.from({ length: count }, (_, at) => lanesOn(at + 1, count).reduce((sum, lane) => sum + load[lane], 0));
}

/**
 * The machines a plan needs, each with its part and whether it starts cargo: none for a reused verdict,
 * else one while the work fits it, and one more while the wait it saves is worth its preparing. The tests fill the machines around the lanes that cannot be shared (`DurationShardSequencer`),
 * so a plan waits for an even share or for its longest lane.
 */
export function machinesFor(plan) {
  if (plan.reusedFrom) return [];
  const tests = testWeight(plan);
  const wait = (count) => {
    const loads = commandLoads(plan, count);
    return Math.max(...loads, loads.reduce((sum, load) => sum + load, tests) / count) / TESTS_AT_ONCE;
  };
  let count = 1;
  while (wait(1) > ONE_MACHINE_SECONDS && wait(count) - wait(count + 1) >= WAIT_SAVED_PER_SECOND * PREPARE_SECONDS) count += 1;
  return Array.from({ length: count }, (_, at) => ({
    part: `${at + 1}/${count}`,
    rust: lanesOn(at + 1, count).some((lane) => usesCargo(plan.lanes[lane].commands ?? [])),
  }));
}

/** The lanes machine `index` of `count` runs: its share of the tests, and the lanes that cannot be shared spread over the machines. */
export function lanesOn(index, count) {
  return [
    ...(index === 1 ? ['gates'] : []),
    ...(index === Math.min(2, count) ? ['mcp'] : []),
    'unit',
    ...(index === count ? ['perf'] : []),
  ];
}

function emit(plan, base = null) {
  validatePlan(plan);
  const { gates, unit, perf, mcp, e2e } = plan.lanes;
  const summary =
    `machines=${machinesFor(plan).length} gates=${gates.run} unit=${unit.mode} perf=${perf.mode} mcp=${mcp.mode} ` +
    `playwright=${e2e.mode} static=${e2e.staticExport} web=${e2e.webSurface}`;
  console.log(`[ci-impact] ${summary} — ${plan.reason}`);
  if (e2e.unmappedPaths.length > 0) {
    console.log(`[ci-impact] Playwright fail-closed paths: ${e2e.unmappedPaths.join(', ')}`);
  }
  const output = process.env.GITHUB_OUTPUT;
  if (!output) return;
  const values = {
    plan: encodeLanePlan(plan),
    machines: JSON.stringify(machinesFor(plan)),
    // The exact commit every lane compares with, so a lane never re-reads a moved branch.
    base: base && /^[a-f0-9]{40}$/.test(base) ? base : '',
    playwright: e2e.mode,
    static: e2e.staticExport,
    web: e2e.webSurface,
  };
  appendFileSync(
    output,
    Object.entries(values)
      .map(([key, value]) => `${key}=${value}\n`)
      .join(''),
  );
}

if (import.meta.main) {
  const baseArg = process.argv.find((arg) => arg.startsWith('--base='))?.slice('--base='.length);
  const reusedRun = process.argv.find((arg) => arg.startsWith('--reused-run='))?.slice('--reused-run='.length) ?? '';
  const compareTo = process.argv.find((arg) => arg.startsWith('--compare-to='))?.slice('--compare-to='.length) ?? '';
  const eventName =
    process.argv.find((arg) => arg.startsWith('--event='))?.slice('--event='.length) ||
    process.env.GITHUB_EVENT_NAME ||
    'pull_request';
  let base;
  let tip = null;
  if (eventName === MAIN_EVENT) {
    // Main's run compares with the last commit whose own run was green, so every merge since, and what
    // a red or a replaced run left unchecked, is in it. origin/main is already HEAD; without a green commit the
    // plan runs every lane.
    const isAncestor = (commit) => {
      try { git(['merge-base', '--is-ancestor', commit, 'HEAD^']); return true; } catch { return false; }
    };
    try { tip = git(['rev-parse', '--verify', 'HEAD^']); } catch { /* a first commit has none */ }
    base = lastGreenCommit(process.env.GREEN_COMMITS, isAncestor);
  } else if (eventName === 'workflow_dispatch') {
    // Only an explicit, plain branch name compares; anything else stays an exhaustive run.
    base = comparableBranch(compareTo)
      ? resolveBase(`origin/${compareTo}`, { fallback: false })
      : null;
  } else {
    base = resolveBase(baseArg?.trim());
  }
  let head = null;
  try {
    head = git(['rev-parse', 'HEAD']);
  } catch {
    // `decide` treats a missing comparison as exhaustive.
  }
  const changed = changedFiles(base, 'ACMRTUXB');
  const moved = changed.includes('scripts/data/vitest-dom-files.json') ? movedDomTests(base) : [];
  const files = unique([...changed, ...moved]);
  const deletedFiles = changedFiles(base, 'D');
  const packageScripts = files.includes('package.json') ? scriptsOnlyChangeSince(base) : null;
  const known = knownAgainst(base, files);
  const plan = withMovedTests(decide({ base, head, files, deletedFiles, eventName, packageScripts, known }), moved);
  const tree = head ? git(['rev-parse', 'HEAD^{tree}']) : null;
  // The run that passed on this tree judged its own difference from the commit before this one, so
  // its verdict stands for the whole only when that commit was green.
  const treeVerdict = reuseTreeVerdict(plan, { eventName, run: base !== null && base === tip ? reusedRun : '', head, tree });
  if (treeVerdict !== plan) {
    console.log(`[ci-impact] main reuse: run ${reusedRun} passed every job on tree ${tree}`);
  }
  emit(treeVerdict, base ?? tip);
}
