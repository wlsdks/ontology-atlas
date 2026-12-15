/** Dogfood, benchmark, performance, and smoke scripts, and the package-script reference check. */

export const rules = [
  {
    order: 530,
    command: 'pnpm test:dogfood:script-refs',
    reason: 'help text, package-script references, or focused wrapper behavior changed',
    matches: [
      /^package\.json$/,
      /^scripts\/lib\/pnpm-script-refs\.(?:mjs|test\.mjs)$/,
      /^scripts\/lib\/ci\/test-name-pattern\.(?:mjs|test\.mjs)$/,
      /^scripts\/ci\/run-focused-node-test\.(?:mjs|test\.mjs)$/,
      /^scripts\/dogfood\/dogfood-mcp-walk\.(?:mjs|test\.mjs)$/,
      /^mcp\/scripts\/verify(?:\.mjs|\/.+\.mjs)$/,
      /^README\.md$/,
      /^docs\/DEVELOPMENT-CHECKS\.md$/,
      /^docs\/benchmark\/README\.md$/,
      /^mcp\/README\.md$/,
      /^scripts\/migrations\/README\.md$/,
      /^\.agents\/skills\/[^/]+\/(?:SKILL|workflow)\.md$/,
      /^\.claude\/rules\/[^/]+\.md$/,
      /^\.claude\/skills\/[^/]+\/(?:SKILL|workflow)\.md$/,
    ],
  },
  {
    order: 620,
    command: 'pnpm test:dogfood:args',
    reason: 'dogfood shortcut argument helper changed',
    matches: [/^scripts\/lib\/dogfood-walk\/dogfood-args\.(?:mjs|test\.mjs)$/],
  },
  {
    order: 860,
    command: 'pnpm test:dogfood:status',
    reason: 'dogfood status shortcut changed',
    matches: [/^scripts\/dogfood\/dogfood-(?:status|query)\.(?:mjs|test\.mjs)$/],
  },
  {
    order: 880,
    command: 'pnpm benchmark --dry-run',
    reason: 'Codex benchmark runner config changed',
    matches: [/^scripts\/benchmark\/benchmark\.mjs$/],
  },
  {
    order: 890,
    command: 'pnpm benchmark:change-flow --dry-run',
    reason: 'end-to-end meaning-to-change benchmark runner config changed',
    matches: [/^scripts\/benchmark\/benchmark-change-flow(?:\.test)?\.mjs$/],
  },
  {
    order: 900,
    command: 'pnpm benchmark:scale --dry-run',
    reason: 'Codex scale benchmark runner config changed',
    matches: [/^scripts\/benchmark\/benchmark-scale\.mjs$/],
  },
  {
    order: 910,
    command: 'node scripts/perf/perf-vault.mjs 10',
    reason: 'vault parser perf smoke changed',
    matches: [/^scripts\/perf\/perf-vault\.mjs$/],
  },
  {
    order: 920,
    command: 'node --test scripts/perf/perf-graph.test.mjs',
    reason: 'graph compiler/query perf audit helper contract changed',
    matches: [/^scripts\/perf\/perf-graph\.(?:mjs|test\.mjs)$/],
  },
  {
    order: 930,
    command: 'pnpm perf:graph:check',
    reason: 'graph compiler/query perf budget changed',
    matches: [/^scripts\/perf\/perf-graph\.mjs$/],
  },
  {
    order: 940,
    command: 'pnpm perf:graph:scale',
    reason: 'graph compiler/query scale budget changed',
    matches: [/^scripts\/perf\/perf-graph\.mjs$/],
  },
  {
    order: 1070,
    command: 'pnpm test:mcp:dogfood:timeout',
    reason: 'MCP dogfood timeout/argument diagnostics changed',
    matches: [/^scripts\/dogfood\/dogfood-mcp-walk\.(?:mjs|test\.mjs)$/],
  },
  {
    order: 1120,
    command: 'pnpm test:mcp:maintenance',
    reason: 'the dogfood maintenance queue reader changed',
    matches: [/^scripts\/dogfood\/dogfood-status\.(?:mjs|test\.mjs)$/],
  },
  {
    order: 1080,
    command: 'pnpm test:mcp:dogfood',
    reason: 'MCP dogfood helper changed',
    matches: [/^scripts\/dogfood\/dogfood-mcp-walk\.(?:mjs|test\.mjs)$/],
  },
];

export const directTests = {
  script: [
    ['scripts/dogfood/dogfood-mcp-walk.mjs', 'scripts/dogfood/dogfood-mcp-walk.test.mjs'],
    ['scripts/dogfood/dogfood-mcp-walk.test.mjs', 'scripts/dogfood/dogfood-mcp-walk.test.mjs'],
    ['scripts/dogfood/dogfood-status.mjs', 'scripts/dogfood/dogfood-status.test.mjs'],
    ['scripts/dogfood/dogfood-status.test.mjs', 'scripts/dogfood/dogfood-status.test.mjs'],
    ['scripts/dogfood/dogfood-query.mjs', 'scripts/dogfood/dogfood-query.test.mjs'],
    ['scripts/dogfood/dogfood-query.test.mjs', 'scripts/dogfood/dogfood-query.test.mjs'],
    ['scripts/ci/run-focused-node-test.mjs', 'scripts/ci/run-focused-node-test.test.mjs'],
    ['scripts/ci/run-focused-node-test.test.mjs', 'scripts/ci/run-focused-node-test.test.mjs'],
    ['scripts/lib/dogfood-walk/dogfood-args.mjs', 'scripts/lib/dogfood-walk/dogfood-args.test.mjs'],
    ['scripts/lib/dogfood-walk/dogfood-args.test.mjs', 'scripts/lib/dogfood-walk/dogfood-args.test.mjs'],
    ['scripts/lib/pnpm-script-refs.mjs', 'scripts/lib/pnpm-script-refs.test.mjs'],
    ['scripts/lib/ci/test-name-pattern.mjs', 'scripts/lib/ci/test-name-pattern.test.mjs'],
    // The test spawns its subject by path, so the import scan cannot find it.
    ['scripts/benchmark/evaluate-wiki-accumulation.mjs', 'scripts/benchmark/evaluate-wiki-accumulation.test.mjs'],
  ],
};
