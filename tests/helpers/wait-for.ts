import { waitFor as domWaitFor, type waitForOptions } from '@testing-library/react';

/**
 * Testing Library's `waitFor`, checking every millisecond instead of every 50. A DOM change wakes
 * `waitFor` at once, but a hook's state, a mock's calls or a store's value change no DOM, so each
 * check that is not yet true sleeps the whole poll interval: a file of a hundred such waits idled
 * five seconds. The condition and the hang limit (`asyncUtilTimeout`) stay as they were; only the
 * idle between a condition coming true and the wait seeing it goes.
 */
export function waitFor<T>(check: () => T | Promise<T>, options?: waitForOptions): Promise<T> {
  return domWaitFor(check, { interval: 1, ...options });
}
