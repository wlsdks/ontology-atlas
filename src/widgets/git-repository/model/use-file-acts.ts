import { useCallback, useEffect, useRef, useState } from "react";

import type { GitChangedRow } from "@/shared/lib/git/repository/changes";
import type { GitShownFile } from "@/shared/lib/git/repository/commit";
import { gitDiscard, gitDiscardAsk, gitHeldTexts, gitPutBack } from "@/shared/lib/git/repository/discard";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";

import { fileActs, type FileActs, type FileSaid } from "./file-acts";

/** A press of *Put back*: `number` of the act or of one file, and the act it belongs to. */
export interface PutBackPress {
  number: number;
  act: number;
  path: string;
  at: number;
  from: number | null;
  /** Discard brought back a file the person had deleted, so this deletes it again. */
  deletes: boolean;
}

/**
 * Discard and *Put back* of one file at a time. What a press came to is said only after `readAgain`, so
 * no result stands beside the rows from before it; it is kept per folder, for the person may be on
 * another screen by then.
 */
export function useFileActs(vaultPath: string, readAgain: () => Promise<unknown>) {
  const [acts, change] = fileActs.use(vaultPath);
  const [isActing, setActing] = useState(false);
  const isBusy = useRef(false);

  const readHeld = useCallback(async () => {
    try {
      change({ held: await gitHeldTexts(vaultPath) });
    } catch (error) {
      reportWebviewError("unhandledrejection", error);
    }
  }, [vaultPath, change]);
  useEffect(() => {
    // Asked on every arrival: this also returns a file that an unexpected end of the app left aside.
    void readHeld();
  }, [readHeld]);

  const alone = async (place: Pick<FileSaid, "path" | "at" | "from">, act: () => Promise<Partial<FileActs> | null>) => {
    if (isBusy.current) return;
    isBusy.current = true;
    setActing(true);
    try {
      const came = await act();
      if (came) change(came);
    } catch (error) {
      change({ asked: null, said: { ...place, kind: "failed", error } });
    } finally {
      isBusy.current = false;
      setActing(false);
    }
  };

  const ask = (file: GitShownFile, kind: GitChangedRow["change"], at: number) => {
    const place = { path: file.path, at, from: null };
    return alone(place, async () => {
      const answer = await gitDiscardAsk(vaultPath, file);
      if (!answer) return null;
      if (answer.state !== "asks") return { asked: null, said: { ...place, kind: "notDiscarded", why: answer } };
      const { said } = fileActs.of(vaultPath);
      // A refusal of this same file is answered by the question; a result of another stands until this one is done.
      return { asked: { file, change: kind, asks: answer }, said: said?.path === file.path ? null : said };
    });
  };
  const cancel = () => change({ asked: null });

  /** `chosen` is what the person had said of the file for the next commit. */
  const discard = async (at: number, chosen: boolean | null) => {
    const { asked: question } = fileActs.of(vaultPath);
    if (!question) return;
    const place = { path: question.file.path, at, from: null };
    const { held, instead } = question.asks;
    await alone(place, async () => {
      const answer = await gitDiscard(vaultPath, { ...question.file, held, instead });
      if (!answer) return null;
      if (answer.state !== "done") return { asked: null, said: { ...place, kind: "notDiscarded", why: answer } };
      await Promise.all([readAgain(), readHeld()]);
      const { chosen: before } = fileActs.of(vaultPath);
      return {
        asked: null,
        said: { ...place, kind: "discarded", question, done: answer },
        chosen: answer.putBack === null || chosen === null ? before : new Map(before).set(answer.putBack, chosen),
      };
    });
  };

  /** Answers whether the file is back, and what had been chosen about it. */
  const putBack = async ({ number, act, path, at, from, deletes }: PutBackPress): Promise<{ chosen: boolean | null } | null> => {
    let isBack = false;
    const place = { path, at, from };
    await alone(place, async () => {
      const answer = await gitPutBack(vaultPath, number);
      if (!answer) return null;
      if (answer.state === "gone") {
        // Pressed in the list, its row stays until the next act: the sentence stands under it.
        if (from === null) await readHeld();
        return { said: { ...place, kind: "notPutBack", putBack: number, why: answer } };
      }
      await Promise.all([readAgain(), readHeld()]);
      if (answer.state !== "back") return { said: { ...place, kind: "notPutBack", putBack: number, why: answer } };
      isBack = true;
      // Said where the file stands again, wherever the press was.
      return { said: deletes ? null : { ...place, from: null, kind: "putBack" } };
    });
    return isBack ? { chosen: fileActs.of(vaultPath).chosen.get(act) ?? null } : null;
  };

  return { ...acts, isActing, ask, cancel, discard, putBack };
}
