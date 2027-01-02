/**
 * The shape of a focused check: what a command runs, how it may share one process with others,
 * and where it belongs in the run's order. Pure functions; the runner and the pass store use them.
 */

const SHELL_META = /[|&;<>()$`'"\\*?[\]{}~!#]/;
const PLAIN_TOKEN = /^[A-Za-z0-9_./@:=+,-]+$/;
const RUNNERS = [
  { kind: 'vitest-run', prefix: 'pnpm exec vitest run' },
  { kind: 'node-test', prefix: 'pnpm exec node --test' },
  { kind: 'node-test', prefix: 'node --test' },
  { kind: 'eslint', prefix: 'pnpm exec eslint' },
];
/** Flags that would collide with the reporters a batch adds, or change what runs per file. */
const UNBATCHABLE_FLAG = /^--(?:reporter|outputFile|test-reporter|test-reporter-destination|shard|changed|related|watch|project|config|root|dir|maxWorkers|test-concurrency|test-only|test-name-pattern|testNamePattern|update|coverage)\b|^-[A-Za-z]$/;
/** A folder or name filter: the report names the files inside it, never the filter itself. */
const ONE_TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]sx?$/;
const PERF_TEST = /\.perf\.test\.[cm]?[jt]sx?$/;

/** Parses the few runner shapes the runner may batch or key by file; anything else is `other`. */
export function parseStep(command) {
  const text = String(command ?? '').trim();
  for (const { kind, prefix } of RUNNERS) {
    if (!text.startsWith(`${prefix} `)) continue;
    const rest = text.slice(prefix.length).trim();
    if (SHELL_META.test(rest)) return { kind: 'other', command: text };
    const tokens = rest.split(/\s+/).filter(Boolean);
    if (!tokens.every((token) => PLAIN_TOKEN.test(token))) return { kind: 'other', command: text };
    const files = tokens.filter((token) => !token.startsWith('-'));
    const flags = tokens.filter((token) => token.startsWith('-'));
    if (files.length === 0) return { kind: 'other', command: text };
    return { kind, prefix, files, flags, command: text };
  }
  return { kind: 'other', command: text };
}

function batchGroup(step) {
  if (step.kind !== 'vitest-run' && step.kind !== 'node-test') return null;
  if (step.flags.some((flag) => UNBATCHABLE_FLAG.test(flag))) return null;
  // A performance file measures a ratio and must run without company (`vitest.config.ts`, `perf`).
  if (step.kind === 'vitest-run' && step.files.some((file) => PERF_TEST.test(file))) return null;
  if (step.files.some((file) => file.includes('..') || file.startsWith('/') || !ONE_TEST_FILE.test(file))) return null;
  return `${step.prefix}\0${[...step.flags].sort().join(' ')}`;
}

/**
 * Merges steps of one runner with identical flags into one entry at the first member's position.
 * The same files run with the same flags; only the startup is shared. A group of one stays as
 * written. Returns `{ command, members, kind }` entries; `members` are the original steps.
 */
export function batchSteps(steps) {
  const entries = [];
  const groups = new Map();
  for (const step of steps) {
    const parsed = parseStep(step.command);
    const group = batchGroup(parsed);
    if (group === null) {
      entries.push({ kind: 'single', command: step.command, members: [{ ...step, parsed }] });
      continue;
    }
    if (!groups.has(group)) {
      const entry = { kind: parsed.kind, prefix: parsed.prefix, flags: parsed.flags, members: [] };
      groups.set(group, entry);
      entries.push(entry);
    }
    groups.get(group).members.push({ ...step, parsed });
  }
  return entries.map((entry) => {
    if (entry.kind === 'single') return entry;
    if (entry.members.length === 1) return { kind: 'single', command: entry.members[0].command, members: entry.members };
    const files = [...new Set(entry.members.flatMap((member) => member.parsed.files))];
    return { ...entry, files, command: [entry.prefix, ...entry.flags, ...files].join(' ') };
  });
}

/**
 * Commands that write the git-ignored output tests read (the docs-vault bundle, the message
 * composites). They run before every other step and are never cached: the content tree cannot see
 * what they write, and a fresh worktree with the same tree still lacks their output.
 */
const GENERATOR = /(?:^|&&\s*)pnpm (?:docs-vault:build|messages:build)(?:\s|$)/;

export function isGeneratorStep(command) {
  return GENERATOR.test(String(command ?? '').trim());
}

const FAST_STATIC = [
  /^pnpm exec eslint /,
  /^pnpm (?:knip|typecheck|lint|source:language|dev-checks:check|agents:check|vault:validate|licenses:check|package:check|desktop:check)(?:\s|$)/,
  /^pnpm docs:[a-z0-9:-]+(?:\s|$)/,
  /^pnpm records?:[a-z0-9:-]+(?:\s|$)/,
];
const SLOW = [
  /\bplaywright test\b/,
  /\bcargo\b/,
  /^pnpm (?:build|build:[a-z0-9:-]+|mcp:build-binary|mcp:differential:build|test:desktop:check|test:mcp:bundle|dogfood:walk|rust:lint:windows)(?:\s|$)/,
];

/**
 * Under a minute, and red more often for their time than any other test: 41 of the 99 red steps in 186
 * local runs (2026-12-25), often after minutes of Rust tests that passed.
 */
const OFTEN_RED = /^(?:pnpm test:contracts|cargo clippy)\b/;
/** Minutes each, though the command names no cargo. A slice keeps them, so they are not in `SLOW`. */
const RUST_TESTS = /^(?:pnpm (?:rust:test|catalogue:check)|node scripts\/ci\/rust-test\.mjs)\b/;

/** -1: generators, 0: failed last time, 1: fast static, 2: tests, 3: slow builds, Rust and browsers. */
export function stepTier(command, { recentFailures = new Set() } = {}) {
  if (isGeneratorStep(command)) return -1;
  if (recentFailures.has(command)) return 0;
  if (FAST_STATIC.some((pattern) => pattern.test(command))) return 1;
  if (SLOW.some((pattern) => pattern.test(command))) return 3;
  return 2;
}

/** Whether a step waits for one of the computer's heavy slots, outside the watch that ends a silent step. */
export const takesHeavySlot = (command) => stepTier(command) === 3 || RUST_TESTS.test(command);

/** Steps with no compiler that still keep a third of the cores busy: three sessions' contract tests at once used all 18. */
export const usesManyCores = (command) => /\bvitest\b|^pnpm test:contracts\b|\bnode --test\b/.test(command);

/** Clippy and the tests of the crates a change touches: slow, yet the proof its author needs first. */
const CRATE_PROOF = /\bcargo (?:clippy|test)\b|\bpnpm rust:test\b/;
/** Below the slow tier, but a sweep of the whole tree or of the built MCP program. */
const WHOLE_TREE = /^pnpm (?:knip|test:mcp:[\w:-]+)(?:\s|$)/;

/**
 * Whether a parallel slice leaves this step to the one run on the integration tree
 * (`checks:changed --slice`, `integration:pr`): every slow step but a crate's own proof, and the
 * whole-tree sweeps. A step added to `SLOW` is left out of slices without a second edit.
 */
export function leftForIntegration(command) {
  if (CRATE_PROOF.test(command)) return false;
  return stepTier(command) === 3 || WHOLE_TREE.test(command);
}

/** A part of a split chain keeps the chain's tier (`splitSlowSteps`) unless it failed last time. */
function tierOf(step, options) {
  const tier = stepTier(step.command, options);
  return tier > 0 && step.tier !== undefined ? step.tier : tier;
}

/** Where a step runs: its tier, with what is often red before the other tests and Rust's tests after them. */
function placeOf(step, options) {
  const tier = tierOf(step, options);
  if (tier < 2) return tier;
  if (OFTEN_RED.test(step.command)) return 1.5;
  return RUST_TESTS.test(step.command) ? 3 : tier;
}

/**
 * Generators first, so no step reads output older than the tree; then cheapest and most likely to
 * fail first. A stable sort keeps the list's own order inside a tier,
 * and a dependency the list encodes lives inside one command (`pnpm build:unless-built && ...`).
 */
export function orderSteps(steps, options = {}) {
  return steps
    .map((step, index) => ({ step, index, place: placeOf(step, options) }))
    .sort((a, b) => a.place - b.place || a.index - b.index)
    .map(({ step }) => step);
}
