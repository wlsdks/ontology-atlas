/**
 * The page a DOM test file gets: Vitest's jsdom page, built anew for each file, inside a worker that
 * goes on to the next file (`pool: 'vmThreads'`). The worker keeps the jsdom library and the compiled
 * code; the file has a window, built-ins, globals and modules of its own.
 *
 * Three things the pool leaves open are closed here:
 *
 * - What every browser has and jsdom lacks (`crypto.subtle`, `performance.mark`, streams) comes from
 *   Node, as it does in Vitest's other pools, where Node's own globals show beside the page's.
 * - `process` is the worker's, so its environment and its listeners are put back after the file.
 * - A page that has ended says `closed`, as a browser's does and jsdom's does not: what a helper started
 *   can answer after the file, and the file's `window` is still there to be asked.
 */
import { builtinEnvironments } from 'vitest/runtime';

/** The user-timing methods, on the page's own object, so a test that replaces one replaces it for itself. */
const USER_TIMING = ['mark', 'measure', 'clearMarks', 'clearMeasures', 'getEntries', 'getEntriesByName', 'getEntriesByType'];

/** Gives `page` each global Node has and it lacks, and the parts jsdom leaves out of two it has. */
export function fillPage(page, node = globalThis) {
  for (const name of Object.getOwnPropertyNames(node)) {
    if (name in page || name.startsWith('__')) continue;
    Object.defineProperty(page, name, { value: node[name], configurable: true, writable: true, enumerable: false });
  }
  for (const name of USER_TIMING) {
    if (name in page.performance) continue;
    Object.defineProperty(page.performance, name, { value: node.performance[name].bind(node.performance), configurable: true, writable: true });
  }
  if (!page.crypto.subtle) Object.defineProperty(page.crypto, 'subtle', { value: node.crypto.subtle, configurable: true });
}

/** Vitest listens to these for the running file from after the page is built until the next file starts. */
const VITEST_LISTENS = ['uncaughtException', 'unhandledRejection'];

/** Remembers the environment and the listeners of `target`; the answer puts them back. */
export function keepProcess(target = process) {
  const env = { ...target.env };
  const listeners = new Map(target.eventNames().map((event) => [event, target.rawListeners(event)]));
  return () => {
    for (const name of Object.keys(target.env)) if (!(name in env)) delete target.env[name];
    for (const [name, value] of Object.entries(env)) if (target.env[name] !== value) target.env[name] = value;
    for (const event of target.eventNames()) {
      const before = listeners.get(event) ?? [];
      const added = target.rawListeners(event).filter((listener) => !before.includes(listener));
      // Vitest's own is the first, since it is there before any code of the file runs.
      for (const listener of VITEST_LISTENS.includes(event) ? added.slice(1) : added) target.removeListener(event, listener);
    }
  };
}

export default {
  ...builtinEnvironments.jsdom,
  async setupVM(options) {
    const page = await builtinEnvironments.jsdom.setupVM(options);
    performance.clearMarks();
    performance.clearMeasures();
    fillPage(page.getVmContext());
    const restoreProcess = keepProcess();
    return {
      getVmContext: page.getVmContext,
      async teardown() {
        restoreProcess();
        Object.defineProperty(page.getVmContext(), 'closed', { value: true });
        await page.teardown();
      },
    };
  },
};
