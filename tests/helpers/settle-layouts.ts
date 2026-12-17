import { act } from "@testing-library/react";

/**
 * Lets every layout answered so far reach the view that asked, for a test whose `open_vault_layout`
 * answers at once: the promises between them settle before the next turn of the event loop.
 */
export async function settleLayouts(): Promise<void> {
  await act(() => new Promise<void>((resolve) => setImmediate(resolve)));
}
