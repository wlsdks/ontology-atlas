import type { Page } from "@playwright/test";

import type { Streams } from "../../src/shared/lib/atlas-client/call";
import { invokeOf, type ActFakes, type OperationFakes } from "../helpers/fake-operations";

/** Of an act, the steps of a press do not cross to the page: only its offer and its last answer do. */
export type PageFakes = OperationFakes & ActFakes;

const fakedOn = new WeakMap<Page, PageFakes>();

/**
 * Answers operations on `page` in place of Rust, from the test's own functions, over the stand-in
 * for the app installed before this: a page test of a new operation touches only its own file. A
 * later call adds to the fakes, or replaces one, from the next page the test opens.
 */
export async function fakeOperations(page: Page, fakes: PageFakes): Promise<void> {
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

/**
 * Tells one stream on `page` in place of Rust: `present` is asked for the snapshot each time a page opens
 * the stream, and the function returned sends one item to every page part that reads it. It stands over
 * the stand-in for the app, as `fakeOperations` does.
 */
export async function fakeStream<Name extends keyof Streams>(page: Page, name: Name, present: () => Streams[Name]["snapshot"]): Promise<(item: Streams[Name]["item"]) => Promise<void>> {
  await page.exposeFunction(`__present_${name}`, present);
  await page.addInitScript((stream) => {
    type Frames = { id: number; onmessage: (frame: unknown) => void };
    type Asked = { ask: string; attachment?: number; frames?: Frames };
    type Invoke = (command: string, input?: Asked, options?: unknown) => Promise<unknown>;
    const shell = window as unknown as { __TAURI_INTERNALS__?: { invoke: Invoke } } & Record<string, unknown>;
    if (!shell.__TAURI_INTERNALS__) throw new Error("fakeStream stands over a stand-in for the app: install that first");
    const below = shell.__TAURI_INTERNALS__.invoke.bind(shell.__TAURI_INTERNALS__);
    const readers = new Map<number, { frames: Frames; at: number }>();
    shell[`__tell_${stream}`] = (body: unknown) => {
      for (const reader of readers.values()) reader.frames.onmessage({ kind: "item", at: (reader.at += 1), body });
    };
    shell.__TAURI_INTERNALS__.invoke = async (command, asked, options) => {
      if (command !== stream || !asked) return below(command, asked, options);
      if (asked.ask === "acknowledge") return true;
      if (asked.ask === "close") readers.delete(asked.attachment!);
      if (asked.ask !== "open") return null;
      const body = await (shell[`__present_${stream}`] as () => Promise<unknown>)();
      readers.set(asked.frames!.id, { frames: asked.frames!, at: 1 });
      asked.frames!.onmessage({ kind: "snapshot", at: 1, body });
      return null;
    };
  }, name);
  return (item) => page.evaluate(([stream, body]) => (window as unknown as Record<string, (body: unknown) => void>)[`__tell_${stream}`]!(body), [name, item] as const);
}
