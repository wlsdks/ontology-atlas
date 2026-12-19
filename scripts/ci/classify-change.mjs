#!/usr/bin/env node
/**
 * Builds one fail-closed CI impact plan from a Git diff. Pull requests and pushes to `main` pay for
 * affected evidence, and a push whose tree already passed every Checks job reuses that verdict;
 * manual runs, shared test configuration and changes to this planner run the exhaustive lanes.
 * The browser lane runs the mapped specs plus the merge smoke set (`merge-smoke-specs.mjs`), and the
 * full suite only when this planner, the browser executor or a root dependency changed.
 * `checks:changed` stays the path -> check authority; the import graph says which test projects a
 * change reaches.
 */

import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { comparableBranch, usablePushBefore } from './plan-base.mjs';
import { verifyReviewedMainPush } from './reviewed-main-push.mjs';
import { importClosure, readTestReach } from '../lib/import-graph/test-reach.mjs';
import { filesNamedBy, packageScriptFiles } from '../lib/ci/package-script-files.mjs';
import { RUST_LINT_COMMAND, WINDOWS_RUST_LINT_COMMAND, isRustCrateTestCommand } from '../lib/check-rules/desktop.mjs';
import { LAYOUT_CRATES, LAYOUT_PROGRAM_CLIENT, LAYOUT_PROGRAM_SWEEP, SOURCE_TEXT_CLIENT } from '../lib/check-rules/map-layout.mjs';

import {
  CI_PLANNER_SURFACE_PATTERNS,
  BROWSER_EXECUTION_SURFACE_PATTERNS,
  normalizeChangedPath,
  suggestFocusedChecks,
} from '../lib/ci/focused-check-suggestions.mjs';

/** Rule 135 of `scripts/lib/check-rules/mcp.mjs`: the release MCP program within its size ceiling. */
export const PROGRAM_SIZE_COMMAND = 'cargo build --release -p mcp-server --manifest-path src-tauri/Cargo.toml && pnpm mcp:program-size:check';

/**
 * Whether one of a lane's commands compiles Rust itself (the program-size check, the differential
 * build), beyond the MCP program its job places first. A job restores that program from a cache keyed
 * by its inputs, and keeps the cargo cache only when such a command will compile after it.
 */
export function compilesRust(commands) {
  return commands.some((command) =>
    command.split('&&').some((part) => /^\s*(?:cargo |pnpm mcp:differential:build\b)/.test(part)),
  );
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
    'node --test scripts/ci/prepush.test.mjs scripts/ci/prepush-times-record.test.mjs scripts/lib/prepush/push-times-record.test.mjs scripts/lib/prepush/unit-pass-record.test.mjs',
    'pnpm test:source:language',
    'pnpm test:docs:language',
    'pnpm test:docs:checks',
    'pnpm test:benchmark',
    'pnpm test:ui:audit',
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
    'pnpm docs:move -- --check',
    // The release MCP program stays within its size ceiling. The gates lane plans it and the
    // `MCP program size` job runs it, beside the lane (`programSizePlanned`).
    PROGRAM_SIZE_COMMAND,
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
  'pnpm exec vitest run tests/contract/ci-gates/node-test-reachability.contract.test.ts',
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
  /^vitest\.config\.ts$/,
  /^vitest\.setup\.ts$/,
  /^tsconfig(?:\.[^/]+)?\.json$/,
];

const MCP_FULL_INPUTS = [
  /^mcp\/package\.json$/,
];

const PLAYWRIGHT_SPEC_PATH = /^tests\/e2e\/(?:[A-Za-z0-9_-][A-Za-z0-9._-]*\/)*[A-Za-z0-9_-][A-Za-z0-9._-]*\.spec\.ts$/;

/**
 * Browser inputs whose reach no mapping can name. Before merge they run the merge smoke set with
 * both separately protected surfaces, not the full suite; the push to `main` runs everything.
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

const KNOWN_PATHS = [
  /^(?:app|assets|docs|docs-i18n|examples|mcp|messages|patches|public|samples|script|scripts|src|src-tauri|templates|tests)\//,
  /^\.(?:agents|claude|codex|github|githooks)\//,
  /^\.(?:env\.example|gitattributes|gitignore|mcp\.json(?:\.example)?|nvmrc)$/,
  /^(?:AGENTS|CLAUDE|CODE_OF_CONDUCT|CONTRIBUTING|NOTICE|README(?:\.(?:ja|ko|zh))?|SECURITY)\.md$/,
  /^LICENSE$/,
  /^(?:eslint\.config\.mjs|index\.html|package\.json|playwright\.config\.ts|pnpm-lock\.yaml|pnpm-workspace\.yaml|rust-toolchain\.toml|tsconfig(?:\.[^/]+)?\.json|vite\.config\.ts|vitest\.config\.ts|vitest\.setup\.ts)$/,
  // A third-party directory reads this at the repository root and nothing here builds from it,
  // so it is known and drives no lane. `glama.json` names who may maintain the Glama listing.
  /^glama\.json$/,
];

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
 * same way: that workflow tests every changed crate and its dependents on the OS it ships on.
 */
export const NATIVE_TOOLCHAIN_COMMANDS = Object.freeze([RUST_LINT_COMMAND, WINDOWS_RUST_LINT_COMMAND]);

export function commandLane(command) {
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

function coversOnly(files, changed) {
  return files.length > 0 && files.every((path) => changed.has(path));
}

function exactContractFiles(command) {
  if (!/^pnpm (?:exec vitest run|test:run)\b/.test(command)) return [];
  return command
    .split(/\s+/)
    .filter((token) => /^tests\/contract\/(?:vault-format|design-tokens|agent-chat|security|desktop|control-adoption|layout|routes|controls|harness|agent-instructions|mcp|analysis|architecture|brand|vault-data|map|typography|messages|ci-gates|cli|library|copy|motion|settings|release\/)?[A-Za-z0-9._/-]+\.test\.ts$/.test(token));
}

/**
 * Contracts that run before every merge whatever the change: the security boundary and the
 * vault write format. Every other contract runs only when the import graph says it reaches a changed
 * file, and in full on a manual run.
 */
export const CORE_CONTRACT_DIRECTORIES = Object.freeze(['tests/contract/security', 'tests/contract/vault-format']);

/**
 * The forbidden patterns `.claude/rules/forbidden.md` says are rejected before merge, and the
 * parity check that keeps that list in step with `docs/DESIGN-SYSTEM.md`. They read the tree or
 * the composed catalogues, so no import edge reaches them; together they take about a second.
 */
export const FORBIDDEN_PATTERN_CONTRACTS = Object.freeze([
  'tests/contract/agent-instructions/design-donts-parity.contract.test.ts',
  'tests/contract/copy/label-decoration.contract.test.ts',
  'tests/contract/design-tokens/design-inline-hex-guard.test.ts',
  'tests/contract/motion/infinite-motion.contract.test.ts',
  'tests/contract/motion/reduced-motion-equivalent.contract.test.ts',
  'tests/contract/routes/retired-routes.contract.test.ts',
]);

/**
 * Each part of the app loads a listed set of message files, and a part that reads one more shows a
 * raw key. These walk the source from each screen and page, so no import edge reaches them.
 */
export const LOADED_MESSAGE_CONTRACTS = Object.freeze([
  'tests/contract/messages/gateway-messages.contract.test.ts',
  'tests/contract/messages/workbench-namespaces.contract.test.ts',
]);

export function coreContractFiles(list = (directory) => (existsSync(directory) ? readdirSync(directory, { recursive: true }) : [])) {
  return unique([
    ...CORE_CONTRACT_DIRECTORIES.flatMap((directory) =>
      list(directory).map((name) => `${directory}/${String(name).replaceAll('\\', '/')}`),
    ),
    ...[...FORBIDDEN_PATTERN_CONTRACTS, ...LOADED_MESSAGE_CONTRACTS].filter((path) => list(path.slice(0, path.lastIndexOf('/'))).some((name) => path.endsWith(`/${name}`))),
  ]).filter((path) => CONTRACT_FILE.test(path)).sort();
}

/**
 * Ratchets count a pattern across the tree and compare with the merge base, so no import edge
 * reaches them; a change to a kind of file they count runs them all (about 6 s). A ratchet is a
 * contract named `*ratchet*` or one that reads `tests/contract/lib/ratchet-base.ts`.
 */
const RATCHET_INPUTS = [/^(?:src|app)\/.+\.(?:tsx?|css)$/, /^messages\//];

export function ratchetContractFiles(root = '.') {
  const directory = `${root}/tests/contract`;
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { recursive: true })
    .map((name) => `tests/contract/${String(name).replaceAll('\\', '/')}`)
    .filter((path) => CONTRACT_FILE.test(path))
    .filter((path) => path.includes('ratchet') || readFileSync(`${root}/${path}`, 'utf8').includes('lib/ratchet-base'))
    .sort();
}

/** A message part reaches its readers through the composed catalogue built from it. */
function withMessageComposites(list) {
  return unique([
    ...list,
    ...list.filter((path) => /^messages\/[^/]+\/[^/]+\.json$/.test(path)).map((path) => `messages/${path.split('/')[1]}.json`),
  ]);
}

/**
 * The whole-graph dead-code analyzer runs on a planned change only when its own scope or adapter
 * changed; otherwise it runs nightly with the rest of the full set.
 */
const KNIP_SELF_INPUTS = [/^scripts\/quality\/dead-code\//];

const CONTRACT_FILE = /^tests\/contract\/(?:vault-format|design-tokens|agent-chat|security|desktop|control-adoption|layout|routes|controls|harness|agent-instructions|mcp|analysis|architecture|brand|vault-data|map|typography|messages|ci-gates|cli|library|copy|motion|settings|release\/)?.+\.test\.ts$/;

function unitPlan({ paths, existingPaths, deletedPaths, suggestions, full }) {
  if (full || paths.some((path) => matchesAny(path, ROOT_UNIT_FULL_INPUTS))) {
    return {
      mode: 'full',
      affected: false,
      contract: 'full',
      contractFiles: [],
      knip: true,
      extraCommands: [],
      needsMcp: true,
      needsLayoutProgram: testsReachingLayoutProgram(readTestReach()).size > 0,
    };
  }

  const rows = suggestions.commands.filter(
    (row) => commandLane(row.command) === 'unit' && !(row.paths.length > 0 && row.paths.every(isGenerated)),
  );
  /*
   * `checks:changed` recommends the full `pnpm test:contracts` locally because some contracts scan
   * the tree from disk. Before merge the planner narrows it to the contracts the import graph
   * reaches plus the core; the full sweep runs after the merge.
   */
  const reach = readTestReach();
  const sources = (list) => list.filter((path) => !isGenerated(path));
  const reachedContracts = reach
    .testsReaching(withMessageComposites([...sources(existingPaths), ...sources(deletedPaths)]))
    .contract.filter((path) => !deletedPaths.includes(path));
  const contractFiles = unique([
    ...existingPaths.filter((path) => CONTRACT_FILE.test(path)),
    ...rows.flatMap((row) => exactContractFiles(row.command)),
    ...reachedContracts,
    ...(paths.some((path) => !isGenerated(path) && matchesAny(path, RATCHET_INPUTS)) ? ratchetContractFiles() : []),
    // The core runs for every change that is not only regenerated output.
    ...(paths.some((path) => !isGenerated(path)) ? coreContractFiles() : []),
  ]).sort();
  const knip = rows.some((row) => row.command === 'pnpm knip') && paths.some((path) => matchesAny(path, KNIP_SELF_INPUTS));
  const graphPaths = existingPaths.filter((path) => !isGenerated(path) && !matchesAny(path, ROOT_VITEST_INPUTS));
  const affected =
    paths.some((path) => !isGenerated(path) && matchesAny(path, ROOT_VITEST_INPUTS)) ||
    (graphPaths.length > 0 && reach.testsReaching(graphPaths).unit.length > 0);
  const changed = new Set(paths);
  // A superset of what the lane runs: every unit file a changed file reaches, generated or not.
  const layout = layoutProgramUse({
    paths,
    reached: [...reach.testsReaching(existingPaths).unit, ...contractFiles],
    layoutTests: testsReachingLayoutProgram(reach),
  });
  const extraCommands = unique(
    rows
      .map((row) => row.command)
      .filter(
        (command) =>
          command !== 'pnpm knip' &&
          command !== 'pnpm test:contracts' &&
          exactContractFiles(command).length === 0 &&
          // The layout rule's sweep (`check-rules/map-layout.mjs`) runs once a file lays the map out.
          (command !== LAYOUT_PROGRAM_SWEEP || layout.rerun) &&
          // The sharded `vitest run --changed` already selects every suite importing a changed
          // file; a row naming only changed files would repeat it unsharded on shard 1.
          !(affected && coversOnly(vitestFileArguments(command), changed)),
      ),
  );
  const contract = contractFiles.length > 0 ? 'focused' : 'skip';
  const mode =
    affected ? 'affected' : contract !== 'skip' || knip || extraCommands.length > 0 ? 'focused' : 'skip';

  return {
    mode,
    affected,
    contract,
    contractFiles,
    knip,
    extraCommands,
    needsMcp: contract !== 'skip' || knip,
    needsLayoutProgram: mode !== 'skip' && layout.needed,
  };
}

/**
 * How a change uses the layout program: `rerun` every test in `layoutTests` (a crate it is built
 * from changed), and whether the lane `needed` the program for those or for a test in `reached`.
 * O(paths + reached).
 */
export function layoutProgramUse({ paths, reached, layoutTests }) {
  if (layoutTests.size === 0) return { rerun: false, needed: false };
  const rerun = paths.some((path) => matchesAny(path, LAYOUT_CRATES));
  return { rerun, needed: rerun || reached.some((test) => layoutTests.has(test)) };
}

/**
 * The Vitest files that can start the program, directly or through a helper: contracts too, some of
 * which run for every change. One that only reads the faked runtime is counted with them, since the
 * import graph cannot tell; it costs a restore of the built program.
 */
function testsReachingLayoutProgram(reach) {
  const { unit, contract } = reach.testsReaching([LAYOUT_PROGRAM_CLIENT, SOURCE_TEXT_CLIENT]);
  return new Set([...unit, ...contract]);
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

function mcpPlan({ suggestions, full }) {
  if (full) {
    return { mode: 'full', commands: [...FULL_LANE_COMMANDS.mcp] };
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
    return { run: true, commands: [...FULL_LANE_COMMANDS.gates], needsMcp: true };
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
  // compiled MCP program's `validate_vault` for that drift, so every gates lane needs the program.
  return { run: true, commands: unique([...commands, 'pnpm vault:audit']), needsMcp: true };
}

/** The suggestions for the files the changed scripts name, plus the package-script guards. */
function packageScriptSuggestions(existing, deleted, scriptFiles) {
  const suggestions = suggestFocusedChecks(
    unique([...existing.filter((path) => path !== 'package.json'), ...scriptFiles]),
    { deletedPaths: deleted },
  );
  const reason = 'package.json scripts changed';
  return {
    ...suggestions,
    commands: [
      ...suggestions.commands,
      ...PACKAGE_SCRIPT_CHECKS.map((command) => ({ command, reason, paths: ['package.json'] })),
    ],
  };
}

/**
 * @param {{
 *   files?: string[], deletedFiles?: string[], forceFull?: boolean, fullReason?: string | null,
 *   packageScripts?: { changed: string[] } | null,
 * }} [options] `packageScripts` says `package.json` changed only in these `scripts` entries.
 */
export function buildImpactPlan({ files = [], deletedFiles = [], forceFull = false, fullReason = null, packageScripts = null } = {}) {
  const paths = unique([...files, ...deletedFiles].map(normalizeChangedPath).filter(Boolean));
  const existing = unique(files.map(normalizeChangedPath).filter(Boolean));
  const deleted = unique(deletedFiles.map(normalizeChangedPath).filter(Boolean));
  const unknownPaths = paths.filter((path) => !matchesAny(path, KNOWN_PATHS));
  const plannerChanged = paths.some((path) =>
    !isSourceTest(path) && matchesAny(path, PLANNER_SURFACE) && !CHECK_RULE_PATH.test(path));
  const scriptsOnly = packageScripts && existing.includes('package.json') ? packageScripts : null;
  const rootAllChanged = paths.some((path) =>
    matchesAny(path, ROOT_ALL_LANE_INPUTS) && !(scriptsOnly && path === 'package.json'));
  const full = forceFull || plannerChanged || rootAllChanged || unknownPaths.length > 0;
  const scriptFiles = scriptsOnly ? packageScriptFiles(scriptsOnly.changed).filter((path) => existsSync(path)) : [];
  const suggestions = scriptsOnly
    ? packageScriptSuggestions(existing, deleted, scriptFiles)
    : suggestFocusedChecks(existing, { deletedPaths: deleted });
  const unit = unitPlan({
    paths,
    existingPaths: existing,
    deletedPaths: deleted,
    suggestions,
    full,
  });
  const mcp = mcpPlan({
    suggestions,
    full: full || paths.some((path) => matchesAny(path, MCP_FULL_INPUTS)),
  });
  // The browser suite runs in full before merge only when the planner or the executor that splits
  // it changed: otherwise the change's own specs and the merge smoke set, and `main` runs the rest.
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
  const gates = gatesPlan({ suggestions, full });
  const perf = perfPlan({ paths, existingPaths: existing, deletedPaths: deleted, full });

  return {
    version: 1,
    full,
    paths,
    unknownPaths,
    reason: forceFull
      ? fullReason ?? 'no safe comparison or exhaustive event — all lanes'
      : plannerChanged
        ? 'CI impact authority changed — exhaustive self-verification'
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
export function decide({ base, head, files = [], deletedFiles = [], eventName = 'pull_request', packageScripts = null }) {
  // A merge group stacks pull requests on today's main, a tree nothing has built: it is exhaustive
  // by name, not by the `eventName !== 'pull_request'` fallthrough below.
  const mergeGroup = eventName === 'merge_group';
  // A manual run given a branch to compare with plans like a pull request against it.
  const comparedDispatch = eventName === 'workflow_dispatch' && Boolean(base);
  const forceFull = mergeGroup ||
    (!['pull_request', 'push'].includes(eventName) && !comparedDispatch) || !base || (head && base === head);
  const fullReason = mergeGroup ? 'merge group: this combination has never been built — exhaustive lanes' : null;
  return buildImpactPlan({ files, deletedFiles, forceFull, fullReason, packageScripts });
}

/** Every lane idle, keeping the changed paths as evidence of what the reused verdict covered. */
function idleLanes() {
  const idle = buildImpactPlan();
  idle.lanes.gates = { ...idle.lanes.gates, run: false, commands: [] };
  return idle.lanes;
}

/**
 * A push to `main` whose tree an earlier Checks run passed in every job (the train's, a pull
 * request's or a nightly run's, found by `find-passing-run-of-tree.mjs`) runs no lane again.
 */
export function reuseTreeVerdict(plan, { eventName, run, head, tree } = {}) {
  const id = Number(run);
  if (eventName !== 'push' || !/^[1-9]\d*$/.test(String(run ?? '')) || !Number.isSafeInteger(id) ||
      !/^[a-f0-9]{40}$/.test(head ?? '') || !/^[a-f0-9]{40}$/.test(tree ?? '') || plan.unknownPaths.length > 0) return plan;
  return {
    ...plan,
    full: false,
    reason: `Checks run ${id} passed every job on this exact tree — its verdict stands`,
    lanes: idleLanes(),
    reusedFrom: { run: id, commit: head, tree },
  };
}

export function reuseReviewedMainPlan(plan, proof, { eventName, base, head } = {}) {
  if (eventName !== 'push' || !base || !head || proof?.skip !== true || proof.commit !== head ||
      !/^[a-f0-9]{40}$/.test(proof.tree ?? '') || !/^[a-f0-9]{40}$/.test(proof.reviewedHead ?? '') ||
      !Number.isSafeInteger(proof.pullRequest) || proof.pullRequest < 1 || plan.unknownPaths.length > 0) return plan;
  return {
    ...plan,
    full: false,
    reason: `exact Git tree already passed required CI in PR #${proof.pullRequest}`,
    lanes: idleLanes(),
    reusedFrom: { pullRequest: proof.pullRequest, commit: head, tree: proof.tree, reviewedHead: proof.reviewedHead },
  };
}

/**
 * After merge the browser lane is exhaustive: every push to `main` runs the full suite, the
 * post-merge measurements and both separately protected surfaces, even when the other lanes reuse
 * the train's reviewed tree. A red result is announced by `pnpm pr:land`, not by a gate.
 */
export function fullBrowserAfterMerge(plan, { eventName } = {}) {
  if (eventName !== 'push') return plan;
  return {
    ...plan,
    reason: `${plan.reason}; browser suite in full after merge`,
    lanes: {
      ...plan.lanes,
      e2e: { mode: 'full', specs: [], unmappedPaths: [], staticExport: true, webSurface: true },
    },
  };
}

export function unitUsesAllShards(unit) {
  return (
    unit.mode === 'full' ||
    unit.affected === true ||
    unit.contract === 'full' ||
    (unit.extraCommands ?? []).some(isRelatedSweep)
  );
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

function changedFiles(base, filter) {
  if (!base) return [];
  const output = git(['diff', '--name-only', `--diff-filter=${filter}`, `${base}...HEAD`]);
  return output ? output.split('\n').filter(Boolean) : [];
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
  const provenance = (number, keys) => Number.isSafeInteger(number) && number >= 1 &&
    keys.every((key) => /^[a-f0-9]{40}$/.test(reused[key] ?? ''));
  if (reused && !(reused.run === undefined
    ? provenance(reused.pullRequest, ['commit', 'tree', 'reviewedHead'])
    : provenance(reused.run, ['commit', 'tree']))) {
    reject('reviewed tree provenance');
  }
  if (!gates || (gates.run !== true && !(reused && gates.run === false)) || typeof gates.needsMcp !== 'boolean') {
    reject('gates verdict');
  }
  requireStringArray(gates.commands, 'gates.commands');

  if (
    !unit ||
    !['skip', 'focused', 'affected', 'full'].includes(unit.mode) ||
    typeof unit.affected !== 'boolean' ||
    !['skip', 'focused', 'full'].includes(unit.contract) ||
    typeof unit.knip !== 'boolean' ||
    typeof unit.needsMcp !== 'boolean' ||
    typeof unit.needsLayoutProgram !== 'boolean'
  ) {
    reject('unit verdict');
  }
  requireStringArray(unit.contractFiles, 'unit.contractFiles');
  requireStringArray(unit.extraCommands, 'unit.extraCommands');
  if (unit.contractFiles.some((path) => !/^tests\/contract\/(?:vault-format|design-tokens|agent-chat|security|desktop|control-adoption|layout|routes|controls|harness|agent-instructions|mcp|analysis|architecture|brand|vault-data|map|typography|messages|ci-gates|cli|library|copy|motion|settings|release\/)?[A-Za-z0-9._/-]+\.test\.ts$/.test(path))) {
    reject('unsafe contract file');
  }
  if (unit.mode === 'skip' && (unit.affected || unit.contract !== 'skip' || unit.knip || unit.extraCommands.length > 0 || unit.needsLayoutProgram)) {
    reject('unit skip contains work');
  }
  if (unit.mode === 'affected' && !unit.affected) reject('affected unit mode has no graph work');
  if (unit.contract === 'focused' && unit.contractFiles.length === 0) {
    reject('focused contract mode has no files');
  }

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

  // A reused tree verifies nothing again, except the browser suite after merge, which is exhaustive.
  const browserAfterMerge = e2e.mode === 'full' && e2e.staticExport && e2e.webSurface;
  const browserIdle = e2e.mode === 'skip' && !e2e.staticExport && !e2e.webSurface;
  if (reused && (plan.full || gates.run || gates.commands.length || unit.mode !== 'skip' ||
      perf.mode !== 'skip' || mcp.mode !== 'skip' || !(browserIdle || browserAfterMerge))) {
    reject('reviewed tree reuse contains unverified lane work');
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
 * (99 % of a 3,469-file plan) stays with the planner's log.
 */
export function encodeLanePlan(plan) {
  return encodePlan({ ...plan, paths: [] });
}

export function decodePlan(encoded) {
  if (!encoded) throw new Error('CI impact plan is missing');
  const plan = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
  return validatePlan(plan);
}

/**
 * Whether the release program's size check runs: the gates lane plans it, and its fat-LTO build runs
 * in a job of its own so the other gates finish without waiting for it.
 */
export function programSizePlanned(plan) {
  if (plan.reusedFrom) return false;
  const { gates } = plan.lanes;
  return (plan.full ? FULL_LANE_COMMANDS.gates : gates.run ? gates.commands : []).includes(PROGRAM_SIZE_COMMAND);
}

/** The gates lane's own commands: every planned gate but the size check its own job runs. */
export function gatesLaneCommands(commands) {
  return commands.filter((command) => command !== PROGRAM_SIZE_COMMAND);
}

/** Gates that read the Rust workspace with `cargo metadata`, beside each other (`CONCURRENT_COMMANDS`). */
export const CARGO_METADATA_GATES = Object.freeze(['pnpm licenses:check', 'pnpm notice:check']);

/**
 * Whether the gates lane starts cargo, so its job installs the pinned toolchain first: two gates
 * started side by side would each install it and one would fail renaming the other's download.
 */
export function gatesUseCargo(commands) {
  const own = gatesLaneCommands(commands);
  return compilesRust(own) || own.some((command) => CARGO_METADATA_GATES.includes(command));
}

/** The script whose findings come from the same `site-data` program (`site-data validate`). */
export const VAULT_VALIDATOR_CLIENT = 'scripts/vault/validate-vault.mjs';

/**
 * Node running its test runner (after any flags, or through the focused wrapper) or the vault
 * validator. A Node test file can start the `site-data` program through a script it spawns or a
 * path it joins, which no import shows: a skill test asks the faked app for a folder's figures that
 * way. So a gate that runs one gets the program, as `checks:changed` builds it before one.
 */
const NODE_RUN_STARTING_SITE_DATA = new RegExp(
  String.raw`\bnode\s+(?:--[\w.=-]+\s+)*(?:--test(?=\s|$)|scripts/ci/run-focused-node-test\.mjs\b|` +
  `${VAULT_VALIDATOR_CLIENT.replaceAll('.', '\\.')}\\b)`,
);

/**
 * Whether a gate may start the `site-data` program: the command, or a package script it reaches
 * through `pnpm <script>`, runs a Node test file or the vault validator. O(script text reached).
 */
export function gateRunsSiteData(command, scripts) {
  const seen = new Set();
  const runs = (text) =>
    NODE_RUN_STARTING_SITE_DATA.test(text) ||
    [...text.matchAll(/\bpnpm (?:run )?([\w:.-]+)/g)].some(([, name]) =>
      typeof scripts[name] === 'string' && !seen.has(name) && seen.add(name) && runs(scripts[name]));
  return runs(command);
}

/**
 * The lanes that start the layout program (`site-data`), which one job builds for the whole run;
 * the gates lane whenever a gate may start it (`gateRunsSiteData`). A planned measurement counts as
 * soon as any measurement lays the map out: `--changed` picks its files later.
 */
export function lanesNeedingLayoutProgram(plan) {
  const { gates, unit, perf } = plan.lanes;
  const gateCommands = plan.full ? FULL_LANE_COMMANDS.gates : gates.commands;
  const scripts = existsSync('package.json') ? JSON.parse(readFileSync('package.json', 'utf8')).scripts ?? {} : {};
  return {
    gates: gates.run && gatesLaneCommands(gateCommands).some((command) => gateRunsSiteData(command, scripts)),
    unit: unit.needsLayoutProgram,
    perf: perf.mode !== 'skip' && readTestReach().testsReaching([LAYOUT_PROGRAM_CLIENT]).perf.length > 0,
  };
}

export function needsMcpProgram(plan) {
  const { gates, unit, mcp } = plan.lanes;
  return (gates.run && gates.needsMcp) || (unit.mode !== 'skip' && unit.needsMcp) || mcp.mode !== 'skip';
}

function emit(plan, base = null) {
  validatePlan(plan);
  const { gates, unit, perf, mcp, e2e } = plan.lanes;
  const summary =
    `gates=${gates.run} unit=${unit.mode} perf=${perf.mode} mcp=${mcp.mode} ` +
    `playwright=${e2e.mode} static=${e2e.staticExport} web=${e2e.webSurface}`;
  console.log(`[ci-impact] ${summary} — ${plan.reason}`);
  if (e2e.unmappedPaths.length > 0) {
    console.log(`[ci-impact] Playwright fail-closed paths: ${e2e.unmappedPaths.join(', ')}`);
  }
  const output = process.env.GITHUB_OUTPUT;
  if (!output) return;
  const layout = lanesNeedingLayoutProgram(plan);
  const values = {
    plan: encodeLanePlan(plan),
    // Whether any lane starts the MCP program, which one job builds for the whole run.
    mcp_program: needsMcpProgram(plan),
    reused: plan.reusedFrom?.run ?? '',
    gates: gates.run,
    gates_needs_mcp: gates.needsMcp,
    gates_compiles_rust: compilesRust(gatesLaneCommands(gates.commands)),
    gates_uses_cargo: gatesUseCargo(gates.commands),
    program_size: programSizePlanned(plan),
    unit: unit.mode,
    unit_needs_mcp: unit.needsMcp,
    // Whether any lane lays the Flat map out, so the `Layout program` job builds it, and which.
    layout_program: layout.gates || layout.unit || layout.perf,
    gates_needs_layout_program: layout.gates,
    unit_needs_layout_program: layout.unit,
    perf_needs_layout_program: layout.perf,
    unit_sharded: unitUsesAllShards(unit),
    // The exact commit every lane compares with, so a lane never re-reads a moved branch.
    base: base && /^[a-f0-9]{40}$/.test(base) ? base : '',
    perf: perf.mode,
    mcp: mcp.mode,
    mcp_compiles_rust: compilesRust(mcp.commands),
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

if (process.argv[1]?.endsWith('classify-change.mjs')) {
  const baseArg = process.argv.find((arg) => arg.startsWith('--base='))?.slice('--base='.length);
  const reusedRun = process.argv.find((arg) => arg.startsWith('--reused-run='))?.slice('--reused-run='.length) ?? '';
  const compareTo = process.argv.find((arg) => arg.startsWith('--compare-to='))?.slice('--compare-to='.length) ?? '';
  const eventName =
    process.argv.find((arg) => arg.startsWith('--event='))?.slice('--event='.length) ||
    process.env.GITHUB_EVENT_NAME ||
    'pull_request';
  // A push must use its exact previous tip, never origin/main (already HEAD).
  // Missing/deleted history fails closed; do not fall back to another range.
  let base;
  if (eventName === 'push') {
    try {
      const before = usablePushBefore(process.env.PUSH_BEFORE);
      if (!before) throw new Error('missing push base');
      base = git(['rev-parse', '--verify', `${before}^{commit}`]);
      git(['merge-base', '--is-ancestor', base, 'HEAD']);
    } catch { base = null; }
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
  const files = changedFiles(base, 'ACMRTUXB');
  const deletedFiles = changedFiles(base, 'D');
  const packageScripts = files.includes('package.json') ? scriptsOnlyChangeSince(base) : null;
  const plan = decide({ base, head, files, deletedFiles, eventName, packageScripts });
  const tree = head ? git(['rev-parse', 'HEAD^{tree}']) : null;
  const treeVerdict = reuseTreeVerdict(plan, { eventName, run: reusedRun, head, tree });
  let proof;
  if (treeVerdict !== plan) {
    console.log(`[ci-impact] main-push reuse: run ${reusedRun} passed every job on tree ${tree}`);
  } else if (eventName === 'push' && base && head) {
    proof = await verifyReviewedMainPush({
      eventName, ref: process.env.GITHUB_REF, sha: head,
      currentTreeSha: git(['rev-parse', 'HEAD^{tree}']),
    });
    console.log(`[ci-impact] main-push reuse: ${proof.reason}`);
  } else if (eventName === 'pull_request' && base && process.env.GITHUB_ACTIONS === 'true' &&
      files.some((path) => /^scripts\/(?:lib\/)?ci\/reviewed-main-push(?:\.test)?\.mjs$/.test(path))) {
    // Exercise the real read-only Actions credential when this reader changes.
    // This diagnostic never replaces the PR's own verification plan.
    const credentialProbe = await verifyReviewedMainPush({
      eventName: 'push', ref: 'refs/heads/main', sha: base,
      currentTreeSha: git(['rev-parse', `${base}^{tree}`]),
    });
    console.log(`[ci-impact] read-only credential probe: ${JSON.stringify(credentialProbe)}`);
  }
  const reviewed = treeVerdict !== plan ? treeVerdict : reuseReviewedMainPlan(plan, proof, { eventName, base, head });
  emit(process.argv.includes('--full-browser-after-merge') ? fullBrowserAfterMerge(reviewed, { eventName }) : reviewed, base);
}
