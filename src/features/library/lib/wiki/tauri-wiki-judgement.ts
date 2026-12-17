import { WIKI_DIR } from "@/shared/lib/library/wiki-page-schema";
import { getTauriInvoke } from "@/shared/lib/vault-folder/native-vault/tauri-vault-runtime";

import type { HeldPageView, PageWriteRequest as PageWriteAsk, PageWriteVerdict } from "./wiki-judgement-protocol";

export type { PageWriteVerdict };

/** The three facts of a permission request the judgement reads; the card owns the rest. */
export interface PageWriteRequest {
  filePath: string | null;
  rawInput: Record<string, unknown>;
  toolKind: string | null;
}

/** `wiki/<slug>.md` when the path is a Markdown file under the vault's wiki folder. */
export function wikiPagePathOf(filePath: string | null, vaultRoot: string): string | null {
  if (!filePath || !vaultRoot) return null;
  const root = vaultRoot.replace(/\/+$/, "");
  if (!filePath.startsWith(`${root}/`)) return null;
  const relative = filePath.slice(root.length + 1);
  if (!relative.startsWith(`${WIKI_DIR}/`) || !relative.endsWith(".md")) return null;
  return relative;
}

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
): Promise<PageWriteVerdict | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  const asked: PageWriteAsk = { rootPath: vaultRoot, filePath: request.filePath, toolKind: request.toolKind, rawInput: request.rawInput, ...(held ? { held } : {}) };
  try {
    return await invoke<PageWriteVerdict | null>("wiki_judge_page_write", { request: asked });
  } catch {
    return null;
  }
}
