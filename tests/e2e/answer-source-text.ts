import type { Page } from "@playwright/test";
import { RECORD_FILES, type SourceTextAnswer, type SourceTextRequest } from "../../scripts/design/look/source-text-program.mjs";
import { serveFakeSourceSearch, type FakeSourceSearchWindow } from "./fake-source-search";

/**
 * Answers the source-text commands, the source search and the share on the map of a faked runtime that has none of its own, from the bytes its
 * own `read_vault_binary_file` gives, so the fake keeps one copy of its files and its one record of
 * what was read. Call it after the script that installs the runtime.
 */
export async function answerSourceText(page: Page): Promise<void> {
  await serveFakeSourceSearch(page);
  await page.addInitScript((recordFiles) => {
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
      if (command === "widest_mapped_share") {
        const answered = await host.__readSourceText({ command, lines: args.lines });
        if ("ok" in answered) return answered.ok;
        throw answered.error;
      }
      const record = recordFiles[command];
      if (record) {
        const rootPath = String(args.vaultPath);
        if (!(await invoke("vault_path_exists", { rootPath, relativePath: record, kind: "file" }))) return { kind: "absent" };
        const answered = await host.__readSourceText({ command, content: (await fileAt(rootPath, record)).content });
        if ("ok" in answered) return answered.ok;
        throw answered.error;
      }
      if (!["read_source_units", "read_source_passage"].includes(command)) return invoke(command, args, options);
      const { rootPath, relativePath, anchor } = args as { rootPath: string; relativePath: string; anchor?: string };
      const answered = await host.__readSourceText({ command, relativePath, anchor, ...(await fileAt(rootPath, relativePath)) });
      if ("ok" in answered) return answered.ok;
      // A command fails with a string, not an Error, as the native bridge delivers it.
      throw answered.error;
    };
  }, RECORD_FILES as Record<string, string>);
}
