import { configure } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import * as React from 'react';
import { beforeEach } from 'vitest';

import { loadStaticVaultSource } from './src/entities/docs-vault/lib/bundled-vault/load-static-vault-source';
import { clearArrivalMemory } from './src/shared/lib/navigation/route-arrival-memory-store';

/**
 * The browser fetches the bundled sample vault the first time a screen shows it; a unit test renders
 * synchronously, so it is in hand before any test file runs, as it was when it was a static import.
 * A test of the loading step itself resets with `resetStaticVaultSourcesForTests`.
 */
await loadStaticVaultSource('storefront');

/**
 * One condition-wait ceiling for the whole suite: it only decides how long a failure takes to report.
 * It sits below `testTimeout` (30 s, `vitest.config.ts`) so a missed wait names the element, not the
 * `it(...)` line. Not a budget; product timing budgets are measured (`.claude/rules/testing.md`).
 */
configure({ asyncUtilTimeout: 15_000 });

/**
 * React's development build records the call stack of every element it makes, to say in a warning who
 * made it, until 10,000 in a second. No test reads that, and it took a fifth of the screen tests'
 * processor time (`docs/improvements/checks/a-test-keeps-no-record-of-who-made-an-element.md`), so the
 * count stands at its limit here. The name is React's own and may go with an upgrade: this then fails.
 */
const reactInternals = (React as unknown as Record<string, object>).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
if (!reactInternals || !('recentlyCreatedOwnerStacks' in reactInternals)) {
  throw new Error('React no longer counts element records as `recentlyCreatedOwnerStacks`: find the new name or remove this block of vitest.setup.ts');
}
Object.defineProperty(reactInternals, 'recentlyCreatedOwnerStacks', { get: () => 10_000, set: () => {}, configurable: true });

/** A screen whose question the missing `site-data` program refused never changes, so no wait is worth its limit. */
(globalThis as Record<symbol, unknown>)[Symbol.for('atlas.site-data-refused')] = () => configure({ asyncUtilTimeout: 1 });

/**
 * jsdom lacks `ResizeObserver` — this is **a hole in the environment**, not a product constraint,
 * so stubbing it per component using it means duplicating the same file three times (there were
 * actually 3 copies). We place it here once.
 *
 * **It does not simulate observation** — it's an empty stub that doesn't call callbacks. What happens
 * during actual size changes is verified in places with layout (browser e2e);
 * here we only establish that "components subscribing to observation render." Faking
 * callbacks would claim the unit test verifies dimensions it actually can't verify.
 */
if (!(globalThis as { ResizeObserver?: unknown }).ResizeObserver) {
  class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = ResizeObserverStub;
}

/** jsdom gives every element an empty box and a `Range` none at all: a range of words gets the same empty box. */
if (typeof Range !== 'undefined') Range.prototype.getBoundingClientRect ??= () => new DOMRect();

/**
 * `window.matchMedia` — **a browser API missing in jsdom**. Same category as the ResizeObserver stub above.
 *
   * ## Why put it in the common setup
   *
   * Failure modes **trigger in unexpected places**: a section added to a page renders a child reading
   * `prefers-reduced-motion`, and unrelated tests of that page turn red. Duplicating stubs per test means the next person hits the same
   * wall again, and the cause looks like their own change.
   *
   * **No risk to the product.** The consumer passes `() => false` as the server snapshot for
   * `useSyncExternalStore`, so pre-render doesn't traverse this path, and real browsers
   * have `matchMedia` without exception. The hole is only in jsdom.
   *
   * Default is **"not reduced"** — since enabling animation is the verification target, that's the default.
   * To test reduced motion, the specific test overrides this stub (the existing two locations already do).
   */
if (typeof window !== 'undefined' && typeof window.matchMedia !== 'function') {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

/**
 * Route-arrival memory lives for the life of the tab, which in a test file is the whole module, so
 * it must be cleared between cases or one case's resolved value leaks into the next. Import the
 * store, not the hook's module, to keep React out of every test file's setup graph.
 */
beforeEach(() => {
  clearArrivalMemory();
});
