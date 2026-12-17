import { useCallback, useRef, useState } from "react";

import { judgePageWrite, wikiPagePathOf, type PageWriteRequest, type PageWriteVerdict } from "@/features/library";

interface HeldVerdict {
  key: string;
  folder: unknown;
  verdict: PageWriteVerdict | null;
}

/**
 * The verdict on the wiki page write the permission card shows, asked of the app when the card
 * first draws it: `null` until the answer comes, for a request it gives no verdict on, and when
 * the folder cannot be read. `folder` changes when the folder's documents or sources do, which asks
 * again while the last verdict on the same request stays shown; an answer to an older question is
 * dropped. Holds one request's verdict.
 */
export function usePageWriteVerdict(vaultRoot: string | null, folder: unknown, judge = judgePageWrite) {
  const [held, setHeld] = useState<HeldVerdict | null>(null);
  const asked = useRef<{ key: string; folder: unknown } | null>(null);
  return useCallback((request: PageWriteRequest): PageWriteVerdict | null => {
    if (!vaultRoot || request.toolKind === "read" || !wikiPagePathOf(request.filePath, vaultRoot)) return null;
    const key = JSON.stringify([vaultRoot, request.filePath, request.toolKind, request.rawInput]);
    const isCurrent = held?.key === key && held.folder === folder;
    if (!isCurrent && (asked.current?.key !== key || asked.current.folder !== folder)) {
      const question = { key, folder };
      asked.current = question;
      void judge(vaultRoot, request).then((verdict) => {
        if (asked.current === question) setHeld({ key, folder, verdict });
      });
    }
    return held?.key === key ? held.verdict : null;
  }, [folder, held, judge, vaultRoot]);
}
