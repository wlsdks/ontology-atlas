import { useEffect, useMemo, useState } from "react";

import { useConversationChanges, useKeptRequestStart } from "@/features/agent-undo";
import type { WikiVerdictLike } from "@/features/library";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";
import { readTauriVaultText, tauriVaultFileExists } from "@/shared/lib/vault-folder/native-vault/tauri-vault-files";
import { readNoteText } from "@/shared/lib/vault-folder/native-vault/tauri-note-texts";

import { pagesToLookAt, pathsOfRequest, type PagesToLookAt, type WrittenPages } from "./written-pages";

const NOTHING: PagesToLookAt & { isUndoUnread: boolean } = { pages: [], undoesAll: false, isUndoUnread: false };

/** What the last request wrote that needs a look, read again as pages are mended and writes are taken back. */
export function usePagesToLookAt(rootPath: string | null, written: WrittenPages | null, verdicts: ReadonlyMap<string, WikiVerdictLike>, knownPages: ReadonlyMap<string, unknown>): PagesToLookAt & { isUndoUnread: boolean } {
  const { changes, isUnread } = useConversationChanges(rootPath, written?.conversation ?? null);
  const start = useKeptRequestStart(rootPath, written?.conversation ?? null);
  const undo = useMemo(() => ({ changes, start }), [changes, start]);
  const unknown = useMemo(() => (written === null ? [] : pathsOfRequest(written, undo).filter((path) => !knownPages.has(path.slice(0, -3)))), [knownPages, undo, written]);
  const gone = useGonePages(rootPath, unknown);
  return useMemo(
    () => (written === null ? NOTHING : { ...pagesToLookAt({ written, undo, verdicts, knownPages, gone }), isUndoUnread: isUnread }),
    [gone, isUnread, knownPages, undo, verdicts, written],
  );
}

/** The listing of the wiki may be older than the request, so where it knows no page the disk is asked. */
function useGonePages(rootPath: string | null, paths: readonly string[]): ReadonlySet<string> {
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (!rootPath || paths.length === 0) return;
    let isWanted = true;
    void Promise.all(paths.map(async (path) => ((await isGone(rootPath, path)) ? [path] : []))).then((found) => {
      if (isWanted) setGone(new Set(found.flat()));
    });
    return () => {
      isWanted = false;
    };
  }, [paths, rootPath]);
  return gone;
}

async function isGone(rootPath: string, path: string): Promise<boolean> {
  try {
    if (!(await tauriVaultFileExists(rootPath, path))) return true;
    const text = await readTauriVaultText(rootPath, path);
    return text !== null && (await readNoteText(text)).frontmatter.kind !== undefined;
  } catch (error) {
    reportWebviewError("unhandledrejection", error);
    return false;
  }
}
