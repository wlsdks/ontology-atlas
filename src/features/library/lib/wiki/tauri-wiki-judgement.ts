import { getTauriInvoke } from "@/shared/lib/vault-folder/native-vault/tauri-vault-runtime";

import type { HeldPageView, PageWriteRequest as PageWriteAsk, PageWriteVerdict } from "./wiki-judgement-protocol";

export type { HeldPageView, PageWriteVerdict };

/** The three facts of a permission request the judgement reads; the card owns the rest. */
export interface PageWriteRequest {
  filePath: string | null;
  rawInput: Record<string, unknown>;
  toolKind: string | null;
}

/**
 * What the app says of a page write: its verdict, `elsewhere` when the disk holds the file outside
 * the wiki after all, or null when it has no verdict and the caller asks instead.
 */
export type PageJudgement = PageWriteVerdict | "elsewhere" | null;

/** The code the command fails with for a folder the disk keeps apart from `wiki/`. */
const NOT_THE_WIKI_FOLDER = "not-the-wiki-folder";

/**
 * The app's verdict on a wiki page write, judged in Rust on the text the tool would leave
 * (`wiki_judge_page_write`): the page, sources and concepts are read from the folder at the request,
 * or `held` is a pass's own view of the page and sources. `null` outside the app, for a request it
 * gives no verdict on, and when the folder or page cannot be read, so the caller asks instead.
 */
export async function judgePageWrite(
  vaultRoot: string,
  request: PageWriteRequest,
  held?: HeldPageView,
): Promise<PageJudgement> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  const asked: PageWriteAsk = { rootPath: vaultRoot, filePath: request.filePath, toolKind: request.toolKind, rawInput: request.rawInput, ...(held ? { held } : {}) };
  try {
    return await invoke<PageWriteVerdict | null>("wiki_judge_page_write", { request: asked });
  } catch (error) {
    return error === NOT_THE_WIKI_FOLDER ? "elsewhere" : null;
  }
}
