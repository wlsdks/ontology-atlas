import type { Page } from "@playwright/test";

import { serveLayoutProgram, type LayoutAnswer } from "../../scripts/design/look/layout-program.mjs";
import { BRANCH_VIEW, FLAT_VIEW, HEX_VIEW, MODEL_VIEW, NEURAL_VIEW } from "../../src/shared/lib/open-vault/view-layout/map-wire";
import type { FakeOpenFolderWindow } from "./fake-open-folder";

/**
 * `open_vault_layout` for every faked app runtime, answered as `src-tauri/crates/vault-screens/src/open_vault/layout.rs`
 * answers it: the body's size and head first, then its number against this page's newest for the
 * same view (a reload forgets them, as the app does), then the app's own Rust code: of the folder
 * `fake-open-folder.ts` holds when the body names it, else through `site-data layout`
 * (`scripts/design/look/layout-program.mjs`) of the graph it carries; a newer request for the view
 * outdates this one until it answers. `answerFlatLayouts` gives it to a fake; a fake that holds or slows it calls
 * `window.__fakeLayoutCommand.layOut(args)` itself.
 */
export interface FakeLayoutCommand {
  /**
   * The reply bytes, or a rejection with the command's code. `wait` runs the ask, so a fake can
   * hold or slow it; the number is checked again once it answers. A model's ask is never held.
   */
  layOut(args: unknown, wait?: (ask: () => Promise<LayoutAnswer>) => Promise<LayoutAnswer>): Promise<ArrayBuffer>;
  /** Every later layout fails with `code`, as the app's command fails, until a call with `null`. A model still answers. */
  refuse(code: string | null): void;
}

export interface FakeLayoutWindow {
  __fakeLayoutCommand: FakeLayoutCommand;
}

/** Gives every document of `page` `window.__fakeLayoutCommand`, for a fake that routes the command itself. */
export async function serveFakeLayoutCommand(page: Page): Promise<void> {
  await serveLayoutProgram(page);
  await page.addInitScript(installFakeLayoutCommand, VIEWS);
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

/** Every view of `map_model::wire::View`; the model, and a branch or a map without a domain, are never numbered. */
const VIEWS = { all: [FLAT_VIEW, HEX_VIEW, MODEL_VIEW, NEURAL_VIEW, BRANCH_VIEW], model: MODEL_VIEW, unnumbered: [MODEL_VIEW, BRANCH_VIEW] };

/** Runs in the page, so it uses nothing from this module but what it is handed. */
function installFakeLayoutCommand(views: typeof VIEWS): void {
  const LAYOUT_REQUEST_BYTES_MAX = 8 * 1024 * 1024;
  /** Byte 5: 0 for a request about the folder held, whose open and revision follow. */
  const GRAPH_SOURCE_AT = 5;
  const host = window as unknown as FakeLayoutWindow &
    Partial<FakeOpenFolderWindow> & { __askLayoutProgram?: (body: string) => Promise<LayoutAnswer> };
  const newestByView = new Map<number, number>();
  let refusal: string | null = null;
  const base64Of = (bytes: Uint8Array) => {
    let text = "";
    for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
    return btoa(text);
  };
  /** The folder held answers a request that names it, in turn behind every change told before it; the layout program one that carries its graph. */
  const ask = async (body: Uint8Array): Promise<LayoutAnswer> => {
    if (body[GRAPH_SOURCE_AT] !== 0 || body.byteLength < GRAPH_SOURCE_AT + 9) return host.__askLayoutProgram!(base64Of(body));
    const read = new DataView(body.buffer, body.byteOffset, body.byteLength);
    const at = { openId: read.getUint32(GRAPH_SOURCE_AT + 1, true), revision: read.getUint32(GRAPH_SOURCE_AT + 5, true) };
    if (!host.__fakeOpenFolder) return { error: "stale-open" };
    return host.__fakeOpenFolder.invoke("open_vault_layout", { at, body: base64Of(body) }, () => Promise.resolve({})).then(
      (ok) => ({ ok: ok as string }),
      (error: unknown) => {
        if (typeof error !== "string") throw error;
        return { error } as LayoutAnswer;
      },
    );
  };
  host.__fakeLayoutCommand = {
    refuse(code) {
      refusal = code;
    },
    // A command fails with a string, not an Error, as the native bridge delivers it.
    async layOut(args, wait = (run) => run()) {
      const body = ArrayBuffer.isView(args) ? new Uint8Array(args.buffer, args.byteOffset, args.byteLength) : null;
      if (!body || body.byteLength > LAYOUT_REQUEST_BYTES_MAX || body.byteLength < 5 || !views.all.includes(body[0]!)) {
        return Promise.reject("layout-malformed");
      }
      const number = new DataView(body.buffer, body.byteOffset + 1, 4).getUint32(0, true);
      const view = body[0]!;
      const numbered = !views.unnumbered.includes(view);
      if (numbered) {
        if (number <= (newestByView.get(view) ?? 0)) return Promise.reject("cancelled");
        newestByView.set(view, number);
      }
      const answered = view === views.model
        ? await ask(body)
        : await wait(() => (refusal === null ? ask(body) : Promise.resolve({ error: refusal } as LayoutAnswer)));
      if (numbered && number !== newestByView.get(view)) return Promise.reject("cancelled");
      if ("error" in answered) return Promise.reject(answered.error);
      return Uint8Array.from(atob(answered.ok), (character) => character.charCodeAt(0)).buffer;
    },
  };
}
