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
    reason: 'the check that a fix has a test that fails without it, the repeat of changed tests, or the review that shows them changed',
    matches: [
      /^scripts\/quality\/(?:fail-first|repeat-changed)\//,
      /^scripts\/ci\/vitest-shard-sequencer\.mjs$/,
      /^scripts\/quality\/source-language\/test-titles\.mjs$/,
      /^scripts\/harness\/(?:review-facts|weakened-checks)(?:\.test)?\.mjs$/,
    ],
  },
  {
    order: 204,
    command: 'pnpm test:brief:new',
    reason: 'the delegation brief, or the labelled mistakes it draws its questions from, changed',
    matches: [/^scripts\/harness\/(?:brief-new(?:\.test)?\.mjs$|mistakes\/)/, /^scripts\/data\/mistakes\.tsv$/],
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
    command: 'pnpm exec vitest run src/shared/lib/cn.test.ts',
    reason: 'Vitest config, setup, or test discovery changed',
    matches: [/^vitest\.config\.ts$/, /^vitest\.setup\.ts$/, /^scripts\/ci\/vitest-(?:isolation|page-environment)\.mjs$/],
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
];
