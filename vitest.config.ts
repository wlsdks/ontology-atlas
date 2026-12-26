import { readFileSync } from 'node:fs';

import { defineConfig, mergeConfig } from 'vitest/config';
import { parseCLI } from 'vitest/node';

import { shareOfMachine } from './scripts/lib/heavy-slots.mjs';
import { PAGE_RISKS, SHARED_CONTEXT_RISKS, filesWith } from './scripts/ci/vitest-isolation.mjs';
import { DurationShardSequencer, VitestFailedFilesReporter, VitestTimingsReporter } from './scripts/ci/vitest-shard-sequencer.mjs';
import viteConfig from './vite.config.ts';

// Only these contract files render components; source/parser guards need no DOM.
const domContracts = [
  'tests/contract/map/node-kind-shape-parity.contract.test.ts',
];
/*
 * `src` `.ts` tests run in plain Node: a jsdom environment and its setup cost a file about 0.4 s on a
 * laptop and 1 s on a CI runner before its first test. The listed ones need a DOM (`window`,
 * `document`, storage, canvas, or a runtime probe that reads `window`) and run with the `.tsx` files
 * in jsdom. The list is read, not imported: Vitest runs every test when a file of its config changes.
 */
const domUnitFiles: string[] = JSON.parse(readFileSync(new URL('./scripts/data/vitest-dom-files.json', import.meta.url), 'utf8')).files;
// Vitest (4 and 5) does not forward CLI exclude options into inline projects.
// Use its own parser and carry the exclusions into both project inventories.
const cli = parseCLI(['vitest', ...process.argv.slice(2)], { allowUnknownOptions: true });
const cliExcludes = cli.options.exclude ?? [];

/** Measurement files, owned by the `perf` project below and kept out of every sharded sweep. */
const PERF_FILES = ['src/**/*.perf.test.{ts,tsx}'];

/** The files that run in a fresh module graph in a child process, because their text says so. */
const isolated = (...patterns: string[]) => filesWith(import.meta.dirname, SHARED_CONTEXT_RISKS, patterns);
const isPlain = (file: string) => !file.includes('.perf.');
const isolatedUnitFiles = isolated('src/**/*.test.ts').filter((file) => isPlain(file) && !domUnitFiles.includes(file));
const isolatedContractFiles = isolated('tests/contract/**/*.test.ts').filter((file) => !domContracts.includes(file));
const domFiles = ['src/**/*.test.tsx', 'src/**/*.spec.{ts,tsx}', ...domUnitFiles, ...domContracts];
const forkedDomFiles = filesWith(import.meta.dirname, PAGE_RISKS, domFiles).filter(isPlain);

/**
 * A ratio of times means nothing beside a folder of other tests on a busy computer, so a run started
 * here measures only when it names a measurement: the file, or the project. CI always measures.
 */
const measures = Boolean(process.env.CI) || cli.filter.some((name) => name.includes('.perf.')) || [cli.options.project ?? []].flat().includes('perf');

/*
 * Every run formats dates in UTC, CI's zone, set before any worker starts (a thread cannot move it);
 * a test about another zone sets its own in a forked file. Why:
 * `docs/records/decisions/2026-12-15-tests-run-in-utc-cb23eb46-4e72-4a07-9640-b5d34b43ca7e.md`.
 */
process.env.TZ = 'UTC';

/*
 * A hang detector, not a budget: the 5,000 ms default has no headroom on starved runners. One value
 * for every invocation including CI; no test narrows it, and product timing claims belong in a
 * measured budget (`.claude/rules/testing.md`). What runs at once shares the cores, so a CI machine
 * with several lanes and `pnpm tests:repeat-changed` stretch it by their number. A hook that prepares
 * a file's tests may take as long as one of them.
 */
const HANG_LIMIT = 30_000 * (Number(process.env.ATLAS_RUNS_AT_ONCE) || 1);

/** `pnpm test:panels-on-terminal` reads the page as it is once Claude Code runs in a terminal of Atlas. */
const alias = process.env.ATLAS_PANELS_ON_TERMINAL
  ? [{ find: '@/shared/config/agent/claude-in-terminal', replacement: `${import.meta.dirname}/tests/helpers/claude-in-terminal-on.ts` }]
  : [];

// The Vite config supplies the transform, the path aliases and the build's variables, so a test reads the code as the build does.
export default defineConfig((env) => mergeConfig(viteConfig(env), {
  resolve: { alias },
  test: {
    // A run started by hand takes the share a heavy step gets, not every core; CI takes them all.
    maxWorkers: Number(shareOfMachine().VITEST_MAX_WORKERS) || undefined,
    globals: true,
    // Vitest reads this from the root alone: a `jsdom` worker whose heap passes it makes way for a new one.
    vmMemoryLimit: '1GB',
    testTimeout: HANG_LIMIT,
    hookTimeout: HANG_LIMIT,
    // `--shard` splits by measured seconds (`scripts/data/vitest-file-durations.json`), not count.
    sequence: { sequencer: DurationShardSequencer },
    // CI sets the first to collect per-file costs for the next rebalance (`pnpm unit:durations`), and
    // `scripts/ci/failed-once.mjs` the second to learn which files failed.
    reporters: [
      'default',
      ...(process.env.VITEST_TIMINGS_FILE ? [new VitestTimingsReporter()] : []),
      ...(process.env.VITEST_FAILED_FILE ? [new VitestFailedFilesReporter()] : []),
    ],
    // Composes messages/<locale>.json from its parts before any test imports it.
    globalSetup: ['./scripts/i18n/build-messages.mjs', './scripts/packaging/site-data.global-setup.mjs'],
    projects: [
      {
        extends: true,
        test: {
          name: 'unit-node',
          environment: 'node',
          // `vitest.setup.ts` only serves rendering: DOM stubs, matchers and the sample vault.
          setupFiles: [],
          /*
           * One module graph per worker thread, as `contract-node` below; the files that replace
           * what another file reads say so (`vitest-isolation.mjs`). 1,019 files isolated in forks:
           * 39 s / 259 s CPU on a laptop.
           */
          isolate: false,
          pool: 'threads',
          include: ['src/**/*.test.ts'],
          exclude: [...PERF_FILES, ...domUnitFiles, ...isolatedUnitFiles, ...cliExcludes],
        },
      },
      {
        extends: true,
        test: {
          name: 'unit-node-isolated',
          environment: 'node',
          setupFiles: [],
          include: [...isolatedUnitFiles],
          exclude: [...cliExcludes],
        },
      },
      {
        extends: true,
        test: {
          name: 'contract-node',
          environment: 'node',
          setupFiles: [],
          /*
           * Files share one module graph per worker thread, as a Spring context is shared across tests:
           * a contract reads files and starts children and keeps no module state another relies on.
           * 256 files: 20.0 s / 128 s CPU isolated in forks, 13.5 s / 82 s here, with every test's
           * verdict the same in three shuffled file orders. A contract that needs a fresh module or a
           * `process.chdir` (refused in a worker thread) is in `contract-node-isolated`.
           */
          isolate: false,
          pool: 'threads',
          // Builds a missing or stale MCP program before the contracts that start it; a no-op in CI.
          globalSetup: ['./tests/contract/support/mcp-program.global-setup.mjs'],
          include: ['tests/contract/**/*.test.ts'],
          exclude: [...domContracts, ...isolatedContractFiles, ...cliExcludes],
        },
      },
      {
        extends: true,
        test: {
          name: 'contract-node-isolated',
          environment: 'node',
          setupFiles: [],
          include: [...isolatedContractFiles],
          exclude: [...cliExcludes],
        },
      },
      {
        extends: true,
        test: {
          name: 'jsdom',
          /*
           * A worker keeps the jsdom library and the compiled code from file to file, and each file
           * still gets a page, built-ins and modules of its own, so nothing is shared to leak and no
           * file has to run alone for it. 158 files: 1,650 thousand million instructions in threads,
           * 825 here (2026-12-25). `scripts/ci/vitest-page-environment.mjs` fills the page as
           * Node's globals did.
           */
          pool: 'vmThreads',
          environment: './scripts/ci/vitest-page-environment.mjs',
          setupFiles: ['./vitest.setup.ts'],
          include: domFiles,
          exclude: ['tests/e2e/**', ...PERF_FILES, ...forkedDomFiles, ...cliExcludes],
        },
      },
      {
        extends: true,
        test: {
          name: 'jsdom-forks',
          environment: 'jsdom',
          setupFiles: ['./vitest.setup.ts'],
          include: [...forkedDomFiles],
          exclude: [...cliExcludes],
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
          include: measures ? [...PERF_FILES] : [],
          exclude: ['tests/e2e/**', ...cliExcludes],
          fileParallelism: false,
        },
      },
    ],
  },
}));
