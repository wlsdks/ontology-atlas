import type { Page } from "@playwright/test";

import { serveLayoutProgram, type LayoutAnswer } from "../../scripts/design/look/layout-program.mjs";

/**
 * `open_vault_layout` for every faked app runtime, answered as `src-tauri/src/open_vault/layout.rs`
 * answers it: the body's size and head first, then its number against this page's newest for the
 * same view (a reload forgets them, as the app does), then the app's own Rust layout through
 * `site-data layout` (`scripts/design/look/layout-program.mjs`); a newer request for the view
 * outdates this one until it answers. `answerFlatLayouts` gives it to a fake; a fake that holds or slows it calls
 * `window.__fakeLayoutCommand.layOut(args)` itself.
 */
export interface FakeLayoutCommand {
  /**
   * The reply bytes, or a rejection with the command's code. `wait` runs the ask, so a fake can
   * hold or slow it; the number is checked again once it answers.
   */
  layOut(args: unknown, wait?: (ask: () => Promise<LayoutAnswer>) => Promise<LayoutAnswer>): Promise<ArrayBuffer>;
  /** Every later answer fails with `code`, as the app's command fails, until a call with `null`. */
  refuse(code: string | null): void;
}

export interface FakeLayoutWindow {
  __fakeLayoutCommand: FakeLayoutCommand;
}

/** Gives every document of `page` `window.__fakeLayoutCommand`, for a fake that routes the command itself. */
export async function serveFakeLayoutCommand(page: Page): Promise<void> {
  await serveLayoutProgram(page);
  await page.addInitScript(installFakeLayoutCommand);
}

/**
 * Answers `open_vault_layout` for a faked runtime that has none of its own, so the map lays out as
 * in the app. Call it after the script that installs the runtime.
 */
export async function answerFlatLayouts(page: Page): Promise<void> {
  await serveFakeLayoutCommand(page);
  await page.addInitScript(() => {
    type Invoke = (command: string, args?: unknown, options?: unknown) => Promise<unknown>;
    const host = window as unknown as FakeLayoutWindow & { __TAURI_INTERNALS__?: { invoke: Invoke } };
    const runtime = host.__TAURI_INTERNALS__;
    // A document the fake left without a runtime has no command to answer.
    if (!runtime) return;
    const invoke = runtime.invoke.bind(runtime);
    runtime.invoke = (command, args, options) =>
      command === "open_vault_layout" ? host.__fakeLayoutCommand.layOut(args) : invoke(command, args, options);
  });
}

/** Runs in the page, so it uses nothing from this module. */
function installFakeLayoutCommand(): void {
  const LAYOUT_REQUEST_BYTES_MAX = 8 * 1024 * 1024;
  /** Flat, hex board and tree (`map_layout::wire::View`). */
  const LAYOUT_VIEWS = [1, 2, 3];
  const host = window as unknown as FakeLayoutWindow & { __askLayoutProgram?: (body: string) => Promise<LayoutAnswer> };
  const newestByView = new Map<number, number>();
  let refusal: string | null = null;
  const base64Of = (bytes: Uint8Array) => {
    let text = "";
    for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
    return btoa(text);
  };
  host.__fakeLayoutCommand = {
    refuse(code) {
      refusal = code;
    },
    // A command fails with a string, not an Error, as the native bridge delivers it.
    async layOut(args, wait = (ask) => ask()) {
      const body = ArrayBuffer.isView(args) ? new Uint8Array(args.buffer, args.byteOffset, args.byteLength) : null;
      if (!body || body.byteLength > LAYOUT_REQUEST_BYTES_MAX || body.byteLength < 5 || !LAYOUT_VIEWS.includes(body[0]!)) {
        return Promise.reject("layout-malformed");
      }
      const number = new DataView(body.buffer, body.byteOffset + 1, 4).getUint32(0, true);
      const view = body[0]!;
      if (number <= (newestByView.get(view) ?? 0)) return Promise.reject("cancelled");
      newestByView.set(view, number);
      const answered = await wait(() =>
        refusal === null ? host.__askLayoutProgram!(base64Of(body)) : Promise.resolve({ error: refusal } as LayoutAnswer),
      );
      if (number !== newestByView.get(view)) return Promise.reject("cancelled");
      if ("error" in answered) return Promise.reject(answered.error);
      return Uint8Array.from(atob(answered.ok), (character) => character.charCodeAt(0)).buffer;
    },
  };
}
