import { useRef, useState } from "react";

import { gitMergeAbort, gitMergeAbortAsk } from "@/shared/lib/git/repository/merge";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";

import { mergeActs, type AbortSaid } from "./merge-acts";
import { asOwnAct } from "./own-acts";
import { tellFilesMoved } from "./read-files";

/** *Abort merge*: asks first, and says what came of it only once everything was read again. */
export function useMergeActs(vaultPath: string, readAgain: () => Promise<unknown>) {
  const [acts, change] = mergeActs.use(vaultPath);
  const [isActing, setActing] = useState(false);
  const isBusy = useRef(false);

  const alone = async (act: () => Promise<AbortSaid | null>) => {
    if (isBusy.current) return;
    isBusy.current = true;
    setActing(true);
    try {
      const said = await asOwnAct(vaultPath, async () => {
        const came = await act().catch((error: unknown): AbortSaid => {
          reportWebviewError("unhandledrejection", error);
          return { kind: "failed", error };
        });
        if (came) await readAgain();
        return came;
      });
      if (said) change({ asked: null, said });
    } finally {
      isBusy.current = false;
      setActing(false);
    }
  };

  const ask = () =>
    alone(async () => {
      const question = await gitMergeAbortAsk(vaultPath);
      if (question?.state === "asks" || question?.state === "waits") change({ asked: question, said: null });
      // The merge is over, or it cannot be aborted here: the next read says which.
      else if (question) await readAgain();
      return null;
    });
  const abort = () =>
    alone(async () => {
      const { asked } = mergeActs.of(vaultPath);
      if (asked?.state !== "asks") return null;
      const answer = await gitMergeAbort(vaultPath, asked.question);
      if (answer?.state === "aborted") tellFilesMoved(vaultPath);
      return answer && { kind: "answered", answer };
    });
  const cancel = () => change({ asked: null });
  const forget = () => change({ said: null });

  return { ...acts, isActing, ask, abort, cancel, forget };
}
