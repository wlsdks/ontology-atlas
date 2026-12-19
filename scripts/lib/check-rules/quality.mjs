/** Whole-repository quality gates: source language, dead code, TypeScript, ESLint, and the Vitest harness. */

export const rules = [
  {
    order: 200,
    command: 'pnpm test:source:language',
    reason: 'source-comment language inventory or ratchet implementation changed',
    matches: [/^scripts\/quality\/source-language\//],
  },
  {
    order: 202,
    command: 'pnpm test:fail-first && pnpm test:review:facts',
    reason: 'the check that a fix has a test that fails without it, or the review that shows it, changed',
    matches: [
      /^scripts\/quality\/fail-first\//,
      /^scripts\/quality\/source-language\/test-titles\.mjs$/,
      /^scripts\/harness\/(?:review-facts|weakened-checks)(?:\.test)?\.mjs$/,
    ],
  },
  {
    order: 205,
    command: 'pnpm exec vitest run tests/contract/ci-gates/test-title-language.contract.test.ts',
    reason: 'a test source changed — its titles and assertion messages are judged against the merge base',
    matches: [/\.(?:test|spec)\.[cm]?[jt]sx?$/],
  },
  {
    order: 205.5,
    command: 'pnpm exec vitest run tests/contract/ci-gates/unread-fixtures.contract.test.ts',
    reason: 'a fixture or a test source changed — a fixture no source names is refused, and no import leads to the check',
    matches: [/^tests\/fixtures\//, /\.(?:test|spec)\.[cm]?[jt]sx?$/, /^src-tauri\/(?:.+\/)?(?:tests?|[a-z_]+_tests)(?:\.rs$|\/)/],
  },
  {
    order: 206,
    command: 'pnpm exec vitest run tests/contract/ci-gates/unit-test-load-safety.contract.test.ts',
    reason: 'a Vitest source changed — no wall-clock reading, real sleep or new per-case time limit outside the perf project',
    matches: [/^(?:src|tests\/contract)\/.+\.(?:test|spec)\.tsx?$/],
  },
  {
    order: 207,
    command: 'pnpm exec vitest run tests/contract/ci-gates/vitest-shared-context.contract.test.ts',
    reason: 'a Vitest source or the project lists changed — a file that replaces a module, a global or the clock must be listed to run alone',
    matches: [/^(?:src|tests\/contract)\/.+\.(?:test|spec)\.tsx?$/, /^vitest\.config\.ts$/],
  },
  {
    order: 208,
    command: 'pnpm exec vitest run tests/contract/ci-gates/child-process-input.contract.test.ts',
    reason: 'a script, a hook or a test changed — a blocking child process given input the usual way can hang its caller forever',
    matches: [/^(?:scripts|mcp)\/.+\.[cm]?js$/, /^\.(?:githooks|agents|(?:claude|codex)\/hooks)\/.+\.(?:mjs|sh)$/, /^\.githooks\/[^/.]+$/, /^tests\/.+\.[cm]?[jt]s$/],
  },
  {
    order: 210,
    command: 'pnpm knip',
    reason: 'dead-code analyzer scope, configuration, package, or implementation changed',
    matches: [
      /^(?:app|src)\/.+\.(?:[cm]?[jt]sx?|css)$/,
      /^scripts\/(?:quality\/dead-code\/.+|.+\.(?:mjs|js))$/,
      /^mcp\/(?:src\/|scripts\/|package\.json$)/,
      /^(?:package(?:-lock)?\.json|pnpm-lock\.yaml|tsconfig(?:\.[^/]+)?\.json|vitest\.config\.ts|playwright\.config\.ts)$/,
    ],
  },
  {
    order: 710,
    command: 'pnpm exec vitest run src/shared/lib/cn.test.ts tests/contract/vault-format/vault-schema.contract.test.ts',
    reason: 'Vitest config, setup, or test discovery changed',
    matches: [/^vitest\.config\.ts$/, /^vitest\.setup\.ts$/],
  },
  {
    order: 970,
    command: 'pnpm typecheck',
    reason: 'TypeScript source or configuration changed',
    /*
     * Do not exclude test files: `tsconfig.test.json` includes them, so CI's `tsc -b` checks them,
     * and vitest does not check types.
     */
    matches: [
      /^src\/.*\.(?:ts|tsx)$/,
      /^tests\/.*\.(?:ts|tsx)$/,
      /^tsconfig(?:\.[^/]+)?\.json$/,
      /^vite\.config\.ts$/,
    ],
  },
  {
    order: 1010,
    command: 'pnpm lint',
    reason: 'ESLint boundary or style rules changed',
    matches: [/^eslint\.config\.mjs$/],
  },
  {
    order: 1011,
    command: 'pnpm exec vitest run tests/contract/architecture/closure-scope-lint.contract.test.ts tests/contract/architecture/platform-text-lint.contract.test.ts',
    reason: 'ESLint rules changed — a rule that stopped refusing passes lint unseen',
    matches: [/^eslint\.config\.mjs$/],
  },
];
