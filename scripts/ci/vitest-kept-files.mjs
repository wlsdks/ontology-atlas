/**
 * A test file that passed on the same inputs is left out of a run that did not name it, so running
 * a folder again after an edit runs the files the edit can reach. `pnpm checks:changed` has kept
 * passes by step for long; this covers the runs people and agents start by hand.
 *
 * Only a unit test whose imports bound what it reads is kept (`stepInputs`). CI keeps nothing and
 * skips nothing.
 */
import { join, relative } from 'node:path';

import {
  createLook, createPassStore, passStoreDirectory, stepInputs, stepKey,
} from '../lib/ci/check-passes.mjs';

/** Options that leave each file's verdict as it is; any other makes the run whole and unrecorded. */
const HARMLESS_OPTIONS = new Set(['--', 'changed', 'color', 'exclude', 'maxWorkers', 'passWithNoTests', 'project', 'related', 'reporter', 'reporters', 'run', 'silent', 'watch']);
/** How many tests run at once, and who holds a turn, change no verdict. */
const HOW_IT_RUNS = /^(?:VITEST_MAX_WORKERS|VITEST_TIMINGS_FILE|ATLAS_HEAVY_\w+|ATLAS_RUNS_AT_ONCE)$/;

/** Some seven whole runs; apart from the browser and Rust passes, which cost more to earn again. */
const MAX_RECORDS = 10_000;

/** Why this run neither skips nor records, or null when it may do both. */
export function wholeRunReason({ options, env = process.env }) {
  if (env.CI) return 'CI';
  if (env.ATLAS_RUN_EVERY_TEST) return 'ATLAS_RUN_EVERY_TEST';
  if (options.watch === true || options.run !== true) return 'watch';
  return Object.keys(options).find((name) => !HARMLESS_OPTIONS.has(name)) ?? null;
}

/** Whether one of the run's filters is `file` itself, not a folder or a part of its name. */
export const isNamed = (file, filters) => filters.some((filter) => filter.replace(/^\.\//, '').replace(/:\d+$/, '') === file || filter.endsWith(`/${file}`));

function keyOf(file, root, look, env) {
  const command = `pnpm exec vitest run ${file}`;
  const inputs = stepInputs(command, { root, look });
  return inputs.scope === 'files' ? stepKey(command, inputs, { root, look, env }) : null;
}

export function createKeptFiles({ root, filters, store, env = process.env, say = console.log }) {
  const settled = Object.fromEntries(Object.entries(env).filter(([name]) => !HOW_IT_RUNS.test(name)));
  const keys = new Map();
  return {
    /** `specs` without the files that passed on these inputs. */
    leaveOut(specs) {
      const look = createLook();
      const passes = new Map();
      for (const spec of specs) {
        const file = relative(root, spec.moduleId).replaceAll('\\', '/');
        const key = keyOf(file, root, look, settled);
        if (!key) continue;
        keys.set(file, key);
        const found = isNamed(file, filters) ? null : store.find(key);
        if (found) passes.set(spec, found.seconds ?? 0);
      }
      // Vitest fails a run without a file, so the quickest one runs.
      if (specs.length > 0 && passes.size === specs.length) {
        const [[quickest]] = [...passes].sort(([, a], [, b]) => a - b);
        passes.delete(quickest);
      }
      const left = specs.filter((spec) => !passes.has(spec));
      const kept = passes.size;
      const seconds = [...passes.values()].reduce((sum, each) => sum + each, 0);
      if (kept > 0) say(`[kept] ${kept} of ${specs.length} test files passed on the same inputs and are not run again (${Math.round(seconds)} s). ATLAS_RUN_EVERY_TEST=1 runs them.`);
      return left;
    },
    /** Records each file that passed whole, unless an input of it changed while it ran. */
    record(modules) {
      const look = createLook();
      for (const module of modules) {
        const file = relative(root, module.moduleId).replaceAll('\\', '/');
        const key = keys.get(file);
        if (!key || !passedWhole(module) || keyOf(file, root, look, settled) !== key) continue;
        const { environmentSetupDuration, prepareDuration, collectDuration, setupDuration, duration } = module.diagnostic();
        const ms = environmentSetupDuration + prepareDuration + collectDuration + setupDuration + duration;
        store.record(key, `pnpm exec vitest run ${file}`, ms / 1000);
      }
      store.prune();
    },
  };
}

/** Every test passed at its first try, or is one the file itself skips. */
function passedWhole(module) {
  if (module.state() !== 'passed') return false;
  for (const test of module.children.allTests()) {
    if (!['passed', 'skipped'].includes(test.result().state) || test.diagnostic()?.flaky) return false;
  }
  return true;
}

/** The kept files of this run, or null when it runs whole. */
export function keptFilesOf(vitest, cli, env = process.env) {
  if (wholeRunReason({ options: cli.options, env })) return null;
  const root = vitest.config.root;
  const directory = passStoreDirectory({ cwd: root });
  if (!directory) return null;
  const store = createPassStore(join(directory, 'unit'), { max: MAX_RECORDS });
  return createKeptFiles({ root, filters: cli.filter, store, env, say: (line) => vitest.logger.log(line) });
}
