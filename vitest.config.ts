import { defineConfig, mergeConfig } from 'vitest/config';
import { parseCLI } from 'vitest/node';

import { DurationShardSequencer, VitestTimingsReporter } from './scripts/ci/vitest-shard-sequencer.mjs';
import { rowProducerHash } from './scripts/lib/row-producer.mjs';
import viteConfig from './vite.config.ts';

// Only these contract files render components; source/parser guards need no DOM.
const domContracts = [
  'tests/contract/brand/brand-asset-parity.contract.test.ts',
  'tests/contract/map/node-kind-shape-parity.contract.test.ts',
];
// Vitest 4 does not forward CLI exclude options into inline projects.
// Use its own parser and carry the exclusions into both project inventories.
const cliExcludes = parseCLI(['vitest', ...process.argv.slice(2)], { allowUnknownOptions: true }).options.exclude ?? [];

/** Measurement files, owned by the `perf` project below and kept out of every sharded sweep. */
const PERF_FILES = ['src/**/*.perf.test.{ts,tsx}'];

// The Vite config supplies the transform, the path aliases and the build's variables, so a test reads the code as the build does.
export default defineConfig((env) => mergeConfig(viteConfig(env), {
  // Only a build names the code that made the derived index's rows; the unit tests assert on that name.
  define: { 'import.meta.env.ATLAS_PUBLIC_ROW_PRODUCER': JSON.stringify(rowProducerHash()) },
  test: {
    globals: true,
    /*
     * A hang detector, not a budget: the 5,000 ms default has no headroom on starved runners. One value
     * for every invocation including CI; no test narrows it, and product timing claims belong in a
     * measured budget (`.claude/rules/testing.md`).
     */
    testTimeout: 30_000,
    // `--shard` splits by measured seconds (`scripts/data/vitest-file-durations.json`), not count.
    sequence: { sequencer: DurationShardSequencer },
    // CI sets the file to collect per-file costs for the next rebalance (`pnpm unit:durations`).
    ...(process.env.VITEST_TIMINGS_FILE
      ? { reporters: ['default', new VitestTimingsReporter()] }
      : {}),
    // Composes messages/<locale>.json from its parts before any test imports it.
    globalSetup: ['./scripts/i18n/build-messages.mjs'],
    projects: [
      {
        extends: true,
        test: {
          name: 'contract-node',
          environment: 'node',
          setupFiles: [],
          include: ['tests/contract/**/*.test.ts', 'tests/helpers/**/*.test.ts'],
          exclude: [...domContracts, ...cliExcludes],
        },
      },
      {
        extends: true,
        test: {
          name: 'jsdom',
          environment: 'jsdom',
          setupFiles: ['./vitest.setup.ts'],
          include: [
            'src/**/*.test.{ts,tsx}',
            'src/**/*.spec.{ts,tsx}',
            ...domContracts,
          ],
          exclude: ['tests/e2e/**', ...PERF_FILES, ...cliExcludes],
        },
      },
      /*
       * A performance file runs alone: its result is a ratio and the side holding memory pays for company
       * in GC. `fileParallelism: false` keeps sibling workers off the machine.
       */
      {
        extends: true,
        test: {
          name: 'perf',
          environment: 'jsdom',
          setupFiles: ['./vitest.setup.ts'],
          include: [...PERF_FILES],
          exclude: ['tests/e2e/**', ...cliExcludes],
          fileParallelism: false,
        },
      },
    ],
  },
}));
