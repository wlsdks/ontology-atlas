import { useCallback, useRef, useState } from "react";

import { judgePageWrite, type PageJudgement } from "@/features/library";
import type { WriteCheck } from "@/widgets/acp-chat-panel";

import { checkInTime, type JudgePageWrite } from "../../lib/turns/check-in-time";
import { wikiWriteOf, type NamedWrite } from "../../lib/turns/wiki-write";

/** A permission request as the card shows it; its id tells it from another request with the same text. */
interface ShownWrite extends NamedWrite {
  requestId?: string | number | null;
  sessionId?: string | null;
}

interface HeldCheck {
  key: string;
  folder: unknown;
  /** Null once the disk said that the file lies outside the wiki. */
  check: WriteCheck | null;
}

const CHECKING: WriteCheck = { state: "checking" };
const UNCHECKED: WriteCheck = { state: "unchecked" };

function checkOf(verdict: PageJudgement): WriteCheck | null {
  if (verdict === "elsewhere") return null;
  return verdict ? { state: "checked", ok: verdict.ok, problems: verdict.problems } : UNCHECKED;
}

/**
 * The check of the wiki page write the permission card shows, asked of the app when the card first
 * draws it: `checking` until the answer comes, `unchecked` when it fails, cannot know the text or is
 * not back in time, and at once for a page no check can answer for, and null for a request that
 * writes no wiki page. `folder` changes when the
 * folder's documents or sources do, which asks again while the last answer on the same request stays
 * shown; an answer to another request is dropped. Holds one request's check.
 */
export function usePageWriteCheck(vaultRoot: string | null, folder: unknown, judge: JudgePageWrite = judgePageWrite) {
  const [held, setHeld] = useState<HeldCheck | null>(null);
  const asked = useRef<{ key: string; folder: unknown } | null>(null);
  return useCallback((request: ShownWrite): WriteCheck | null => {
    if (!vaultRoot) return null;
    const write = wikiWriteOf(request, vaultRoot);
    if (write.state === "none") return null;
    if (write.state === "unjudged") return UNCHECKED;
    const { rawInput, toolKind } = request;
    const key = JSON.stringify([vaultRoot, request.sessionId, request.requestId, write.filePath, toolKind, rawInput]);
    const isCurrent = held?.key === key && held.folder === folder;
    if (!isCurrent && (asked.current?.key !== key || asked.current.folder !== folder)) {
      const question = { key, folder };
      asked.current = question;
      void checkInTime(judge, vaultRoot, { filePath: write.filePath, rawInput, toolKind }).then((verdict) => {
        if (asked.current?.key !== key) return;
        const answer: HeldCheck = { key, folder, check: checkOf(verdict) };
        // An older folder's answer ends the first wait, so a folder that keeps changing cannot prolong it.
        setHeld((shown) => (asked.current === question || shown?.key !== key ? answer : shown));
      });
    }
    return held?.key === key ? held.check : CHECKING;
  }, [folder, held, judge, vaultRoot]);
}
