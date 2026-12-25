import type { Page } from "@playwright/test";

import { serveSourceText, type SourceTextAnswer, type SourceTextRequest } from "../../scripts/design/look/source-text-program.mjs";

/**
 * `search_source_units` and `close_source_search` for every faked app runtime, as
 * `src-tauri/crates/vault-screens/src/source_search.rs` answers them: each file is asked of the app's own Rust matcher
 * through `site-data serve` (`scripts/design/look/source-text-program.mjs`), a file that cannot be
 * read is named in `unread`, files are told of as they land, and a newer search or a close outdates this
 * one. Nothing here matches text. Every file is read again for every search: the fake keeps none.
 */
export interface FakeSourceSearch {
  /** `fileAt` gives a file of the folder, or rejects where the native read would. */
  search(args: unknown, fileAt: (path: string) => Promise<SearchedFile>): Promise<unknown>;
  close(args: unknown): void;
}

export type SearchedFile = Pick<SourceTextRequest, "content" | "mtimeMs">;

export interface FakeSourceSearchWindow {
  __fakeSourceSearch: FakeSourceSearch;
}

/** Gives every document of `page` `window.__fakeSourceSearch`, for a fake that routes the commands itself. */
export async function serveFakeSourceSearch(page: Page): Promise<void> {
  await serveSourceText(page);
  await page.addInitScript(installFakeSourceSearch);
}

/** Runs in the page, so it uses nothing from this module. */
function installFakeSourceSearch(): void {
  const host = window as unknown as FakeSourceSearchWindow & { __readSourceText(request: SourceTextRequest): Promise<SourceTextAnswer> };
  let newest = 0;
  host.__fakeSourceSearch = {
    async search(args, fileAt) {
      const { number, needle, paths, progress } = args as {
        number: number;
        needle: string;
        paths: string[];
        progress: { onmessage(landed: { read: number[]; hits: unknown[] }): void };
      };
      // A command fails with a string, not an Error, as the native bridge delivers it.
      if (number <= newest) return Promise.reject("cancelled");
      newest = number;
      const answers = await Promise.all(
        paths.map(async (relativePath, file) => {
          const sent = await fileAt(relativePath).catch(() => null);
          const answered = sent && (await host.__readSourceText({ command: "search_source_units", relativePath, needle, ...sent }));
          // No reader takes a PDF's text; the program answers one as a file without the words.
          const told = answered && "ok" in answered && !relativePath.endsWith(".pdf") ? answered : null;
          const hits = told?.ok ? [{ file, ...told.ok }] : [];
          if (number === newest) progress.onmessage({ read: [file], hits });
          return { hits, unread: told ? [] : [file] };
        }),
      );
      if (number !== newest) return Promise.reject("cancelled");
      return { hits: answers.flatMap((answer) => answer.hits), capped: false, unread: answers.flatMap((answer) => answer.unread) };
    },
    close(args) {
      newest = Math.max(newest, (args as { number: number }).number);
    },
  };
}
