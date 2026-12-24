import type { Page } from "@playwright/test";

import { invokeOf, type OperationFakes } from "../helpers/fake-operations";

const fakedOn = new WeakMap<Page, OperationFakes>();

/**
 * Answers operations on `page` in place of Rust, from the test's own functions, over the stand-in
 * for the app installed before this: a page test of a new operation touches only its own file. A
 * later call adds to the fakes, or replaces one, from the next page the test opens.
 */
export async function fakeOperations(page: Page, fakes: OperationFakes): Promise<void> {
  const standing = fakedOn.get(page);
  const all = Object.assign(standing ?? {}, fakes);
  if (!standing) {
    fakedOn.set(page, all);
    const invoke = invokeOf(all);
    // A refusal is carried as a value: one thrown here would reach the page as its message alone.
    await page.exposeFunction("__fakedOperation", (command: string, input: unknown) =>
      invoke(command, input).then((answer) => ({ answer }), (refusal: unknown) => ({ refusal })));
  }
  await page.addInitScript((names) => {
    type Invoke = (command: string, input?: unknown, options?: unknown) => Promise<unknown>;
    const shell = window as unknown as { __TAURI_INTERNALS__?: { invoke: Invoke }; __fakedOperation: Invoke };
    if (!shell.__TAURI_INTERNALS__) throw new Error("fakeOperations stands over a stand-in for the app: install that first");
    const below = shell.__TAURI_INTERNALS__.invoke.bind(shell.__TAURI_INTERNALS__);
    shell.__TAURI_INTERNALS__.invoke = async (command, input = {}, options) => {
      if (!names.includes(command)) return below(command, input, options);
      const said = (await shell.__fakedOperation(command, input)) as { answer: unknown } | { refusal: unknown };
      if ("refusal" in said) throw said.refusal;
      return said.answer;
    };
  }, Object.keys(fakes));
}
