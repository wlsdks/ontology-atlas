/** CI planning and landing: the impact planner, Playwright allocation, pre-push, the lander, and this advisor itself. */

/**
 * What `.github/check-programs.yml` is generated from: every module the generator imports
 * (`scripts/ci/check-programs.test.mjs` holds this list to its import closure), the rule files it
 * reads by listing, the hook and workflows it scans, the package scripts it resolves (and the
 * exact pin of its YAML writer), and the file itself.
 */
export const CHECK_PROGRAMS_INPUTS = Object.freeze([
  /^scripts\/ci\/(?:check-programs|classify-change|merge-smoke-specs|near-tests|plan-base|run-ci-lane|vitest-weights|rust-impact|rust-test-crates|suggest-focused-checks)\.mjs$/,
  /^scripts\/data\/vitest-file-durations\.json$/,
  /^scripts\/lib\/ci\/(?:check-lanes|check-passes|check-steps|comment-only-change|focused-check-suggestions|focused-checks-proof|known-against-base|left-programs|local-run|package-script-files|playwright-server-owner|quarantine|rust-named-paths|source-rules-command|step-output|watched-step|kept-passes\/[a-z-]+)\.mjs$/,
  /^scripts\/lib\/(?:area-crates|build-jobs|frontmatter-codec|heavy-(?:queue|slots)|spawn-with-input|vault\/vault-freshness-drift|import-graph\/(?:message-readers|test-reach)|landing\/worktree-overlap)\.mjs$/,
  /^scripts\/(?:lib\/web\/built-folders|web\/build-unless-built)\.mjs$/,
  /^scripts\/quality\/source-language\/source-paths\.mjs$/,
  /^scripts\/desktop\/whole-rust-run\.mjs$/,
  /^scripts\/(?:packaging\/build-site-data|lib\/packaging\/(?:program-inputs|rust-flags))\.mjs$/,
  /^scripts\/lib\/check-rules\//,
  /^\.githooks\/pre-push$/,
  /^\.github\/workflows\/[^/]+\.ya?ml$/,
  /^\.github\/check-programs\.yml$/,
  /^package\.json$/,
]);

/**
 * The one list of files that ARE the CI planner. `classify-change.mjs` imports it as what runs every
 * gate, MCP check and browser spec (PLANNER_SURFACE), so that promise and the `test:ci:impact` rule cannot drift apart. The
 * rule files here are planner surface too.
 */
export const BROWSER_EXECUTION_SURFACE_PATTERNS = Object.freeze([
  /^scripts\/ci\/run-playwright-ci(?:\.test)?\.mjs$/,
  /^scripts\/data\/playwright-file-durations\.json$/,
]);

export const CI_PLANNER_SURFACE_PATTERNS = Object.freeze([
  /^scripts\/lib\/ci\/package-script-files(?:\.test)?\.mjs$/,
  /^scripts\/ci\/(?:classify-change|near-tests|plan-base)(?:\.test)?\.mjs$/,
  /^scripts\/ci\/run-ci-lane(?:\.test)?\.mjs$/,
  /^scripts\/ci\/merge-smoke-specs\.mjs$/,
  /^scripts\/lib\/ci\/(?:focused-check-suggestions(?:\.test)?|known-against-base(?:\.test)?|rust-named-paths)\.mjs$/,
  /^scripts\/lib\/check-rules\//,
  /^scripts\/lib\/import-graph\//,
  /^scripts\/ci\/suggest-focused-checks(?:\.test)?\.mjs$/,
  /^\.github\/workflows\/(?:checks|e2e)\.yml$/,
  /^\.github\/actions\/setup-playwright\/action\.yml$/,
]);

/**
 * Every path the CI planner has a namespace for. `classify-change.mjs` plans the whole set and its
 * own test fails for a tracked path outside this list, so a new root file or top-level folder is
 * named here in the change that adds it.
 */
export const PLANNED_PATHS = Object.freeze([
  /^(?:app|assets|docs|docs-i18n|examples|mcp|messages|patches|public|samples|script|scripts|src|src-tauri|templates|tests)\//,
  /^\.(?:agents|claude|codex|github|githooks)\//,
  /^\.(?:env\.example|gitattributes|gitignore|mcp\.json(?:\.example)?|nvmrc)$/,
  /^(?:AGENTS|CLAUDE|CODE_OF_CONDUCT|CONTRIBUTING|NOTICE|README(?:\.(?:ja|ko|zh))?|SECURITY)\.md$/,
  /^LICENSE$/,
  /^(?:eslint\.config\.mjs|index\.html|package\.json|playwright\.config\.ts|pnpm-lock\.yaml|pnpm-workspace\.yaml|rust-toolchain\.toml|tsconfig(?:\.[^/]+)?\.json|vite\.config\.ts|vitest\.config\.ts|vitest\.setup\.ts)$/,
  // Cargo's settings for every crate; `rust-impact.mjs` selects every crate on it.
  /^\.cargo\/config\.toml$/,
  // A third-party directory reads this at the repository root and nothing here builds from it,
  // so it is known and drives no lane. `glama.json` names who may maintain the Glama listing.
  /^glama\.json$/,
]);

const OUTSIDE_THE_PLANNED_PATHS = new RegExp(`^(?!${PLANNED_PATHS.map((known) => `(?:${known.source})`).join('|')})`);

export const rules = [
  {
    order: 50,
    command: 'node --test scripts/ci/run-playwright-ci.test.mjs',
    reason: 'browser file allocation, coverage verification, timing estimates, or the quarantine changed',
    matches: [/^scripts\/ci\/run-playwright-ci(?:\.test)?\.mjs$/, /^scripts\/data\/playwright-file-durations\.json$/, /^scripts\/ci\/refresh-playwright-durations\.mjs$/, /^scripts\/ci\/run-ci-lane(?:\.test)?\.mjs$/, /^scripts\/(?:lib\/)?ci\/quarantine\.mjs$/, /^tests\/quarantine\.json$/],
  },
  {
    order: 52,
    command: 'node --test scripts/ci/vitest-shard-sequencer.test.mjs',
    reason: 'unit shard balancing, its timing reporter, or its weights changed',
    matches: [/^scripts\/ci\/(?:vitest-shard-sequencer|vitest-weights|refresh-vitest-durations)(?:\.test)?\.mjs$/, /^scripts\/data\/vitest-file-durations\.json$/],
  },
  {
    order: 55,
    command: 'node --test scripts/ci/gate-yield.test.mjs',
    reason: 'the CI gate-yield report or its aggregation changed',
    matches: [/^scripts\/ci\/gate-yield(?:\.test)?\.mjs$/],
  },
  { order: 60, command: 'node --test scripts/ci/prepush.test.mjs', reason: 'pre-push scope or failure propagation changed', matches: [/^scripts\/ci\/prepush(?:-unit-plan)?(?:\.test)?\.mjs$/, /^scripts\/lib\/prepush\//, /^\.githooks\/pre-push$/, /^scripts\/ci\/suggest-focused-checks\.mjs$/] },
  {
    order: 70,
    command: 'pnpm test:ci:impact',
    reason: 'CI impact planner, executor, or workflow wiring changed',
    matches: [...CI_PLANNER_SURFACE_PATTERNS, ...BROWSER_EXECUTION_SURFACE_PATTERNS],
  },
  {
    order: 71,
    command: 'pnpm test:ci:impact',
    reason: 'the CI planner names no namespace for this path, so its test fails in CI: add the path to PLANNED_PATHS',
    matches: [OUTSIDE_THE_PLANNED_PATHS],
  },
  {
    order: 75,
    command: 'node --test scripts/ci/check-programs.test.mjs',
    reason: 'the declared check programs file is generated from these; a stale one misgroups CI jobs on Harness › Checks',
    matches: CHECK_PROGRAMS_INPUTS,
  },
  {
    order: 80,
    command: 'pnpm test:pr:land',
    reason: 'the landing sequence or its state machine changed',
    matches: [/^scripts\/landing\/pr-land(?:\.test)?\.mjs$/, /^scripts\/lib\/landing\/pr-land\//],
  },
  {
    order: 640,
    command: 'pnpm test:checks:changed',
    reason: 'changed-path focused-check advisor changed',
    matches: [
      /^scripts\/lib\/ci\/focused-check-suggestions\.(?:mjs|test\.mjs)$/,
      /^scripts\/lib\/ci\/rust-named-paths\.mjs$/,
      /^scripts\/ci\/suggest-focused-checks\.(?:mjs|test\.mjs)$/,
      /^scripts\/lib\/check-rules\//,
      /^scripts\/lib\/import-graph\//,
    ],
  },
  {
    order: 680,
    command: 'pnpm exec node --test scripts/ci/classify-change.test.mjs',
    reason: 'the CI change classifier decides what CI runs at all',
    matches: [/^scripts\/ci\/classify-change\.(?:mjs|test\.mjs)$/],
  },
];
