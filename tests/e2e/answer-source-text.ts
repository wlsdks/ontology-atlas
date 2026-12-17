import type { Page } from "@playwright/test";
import type { SourceTextAnswer, SourceTextRequest } from "../../scripts/design/look/source-text-program.mjs";
import { serveFakeSourceSearch, type FakeSourceSearchWindow } from "./fake-source-search";

/**
 * Answers the source-text commands, the source search and the share on the map of a faked runtime that has none of its own, from the bytes its
 * own `read_vault_binary_file` gives, so the fake keeps one copy of its files and its one record of
 * what was read. It also answers the editor's two commands that touch no file, a key edit of a
 * text the screen holds and the slug of a title, with the app's own Rust (`serve/vault_edit.rs`).
 * Call it after the script that installs the runtime.
 */
export async function answerSourceText(page: Page): Promise<void> {
  await serveFakeSourceSearch(page);
  await page.addInitScript(() => {
    type Invoke = (command: string, args?: Record<string, unknown>, options?: unknown) => Promise<unknown>;
    const host = window as unknown as FakeSourceSearchWindow & {
      __TAURI_INTERNALS__: { invoke: Invoke };
      __readSourceText(request: SourceTextRequest | { command: string; [field: string]: unknown }): Promise<SourceTextAnswer>;
    };
    const runtime = host.__TAURI_INTERNALS__;
    const invoke = runtime.invoke.bind(runtime);
    const fileAt = async (rootPath: string, relativePath: string) => {
      // The binary read's shape: the modified time as a little-endian u64, then the file.
      const stamped = (await invoke("read_vault_binary_file", { rootPath, relativePath })) as ArrayBuffer;
      return { mtimeMs: Number(new DataView(stamped).getBigUint64(0, true)), content: [...new Uint8Array(stamped, 8)] };
    };
    runtime.invoke = async (command, args = {}, options) => {
      if (command === "close_source_search") return host.__fakeSourceSearch.close(args);
      if (command === "search_source_units") {
        return host.__fakeSourceSearch.search(args, (path) => fileAt(String(args.rootPath), path));
      }
      if (command === "widest_mapped_share" || command === "vault_edit_text" || command === "vault_edit_slug") {
        const line =
          command === "widest_mapped_share"
            ? { command, lines: args.lines }
            : command === "vault_edit_text"
              ? { command, text: args.text, updates: args.updates }
              : { command, title: args.title, kind: args.kind ?? null };
        const answered = await host.__readSourceText(line);
        if ("ok" in answered) return answered.ok;
        throw answered.error;
      }
      if (!["read_source_units", "read_source_passage", "read_source_outline"].includes(command)) return invoke(command, args, options);
      const { rootPath, relativePath, anchor } = args as { rootPath: string; relativePath: string; anchor?: string };
      const answered = await host.__readSourceText({ command, relativePath, anchor, ...(await fileAt(rootPath, relativePath)) });
      if ("ok" in answered) return answered.ok;
      // A command fails with a string, not an Error, as the native bridge delivers it.
      throw answered.error;
    };
  });
}
