import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { useTranslations } from "use-intl";

import { deleteWikiFile } from "@/features/library";
import { ChangedOnDiskError } from "@/shared/lib/vault-folder/native-vault/changed-on-disk";
import type { useToast } from "@/shared/ui";

import type { AcceptedAnswer, useAnswerRefresh } from "../../lib/questions/use-answer-refresh";
import type { LibrarySelection } from "../library-selection";

/** Puts a waiting new answer in the place of a saved one, and back again while its file is as Atlas wrote it. */
export function useAnswerChoice({ handle, answerRefresh, knownSlugs, readFolder, markSelfWrite, unmarkSelfWrite, latestSelectedRef, choose, toast, t }: {
  handle: FileSystemDirectoryHandle | null;
  answerRefresh: Pick<ReturnType<typeof useAnswerRefresh>, "rewrites" | "accept">;
  knownSlugs: ReadonlySet<string>;
  /** Reads the folder again, so the saved file is listed without waiting for its watcher. */
  readFolder: () => Promise<void>;
  markSelfWrite: (slug: string) => void;
  unmarkSelfWrite: (slug: string) => void;
  latestSelectedRef: RefObject<LibrarySelection>;
  choose: (next: LibrarySelection) => void;
  toast: ReturnType<typeof useToast>;
  t: ReturnType<typeof useTranslations<"library">>;
}): (slug: string) => void {
  const { rewrites, accept } = answerRefresh;
  /** A saved answer the folder does not list yet. */
  const [placing, setPlacing] = useState<{ from: string; saved: AcceptedAnswer } | null>(null);

  // A person who leaves before the folder lists it finds the draft gone, not waiting for good.
  const awayRef = useRef(false);
  const unlistedRef = useRef<AcceptedAnswer | null>(null);
  useEffect(() => {
    awayRef.current = false;
    return () => {
      awayRef.current = true;
      unlistedRef.current?.settle();
    };
  }, []);

  /** Moves the reader only while the person still stands on the answer that goes. */
  const follow = useCallback((from: string, to: string) => {
    const open = latestSelectedRef.current;
    if (open?.kind === "wiki" && open.slug === from) choose({ kind: "wiki", slug: to });
  }, [choose, latestSelectedRef]);

  // The draft stands until its file can be opened, so the page never goes blank on the way.
  useLayoutEffect(() => {
    if (!handle || !placing || !knownSlugs.has(placing.saved.slug)) return;
    const { from, saved } = placing;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the folder's listing is what ends the wait.
    setPlacing(null);
    unlistedRef.current = null;
    saved.settle();
    follow(from, saved.slug);
    toast.show(t(saved.needsReview ? "answers.savedNeedsReview" : "answers.band.used"), saved.needsReview ? "error" : "success", {
      label: t("wiki.undo"),
      onClick: () => void deleteWikiFile(handle, saved.path, saved.text).then(
        () => {
          saved.putBack();
          follow(saved.slug, from);
          toast.show(t("answers.band.putBack"), "success");
        },
        (error: unknown) => toast.show(t(error instanceof ChangedOnDiskError ? "wiki.undoChanged" : "wiki.undoFailed"), "error"),
      ),
    });
  }, [follow, handle, knownSlugs, placing, t, toast]);

  return useCallback((slug) => {
    const waiting = rewrites.get(slug);
    if (waiting?.phase !== "ready") return;
    const written = waiting.draft.page.slug;
    // The folder's watcher hears the file before the save returns.
    markSelfWrite(written);
    void accept(slug).then((saved) => {
      if (!saved) return unmarkSelfWrite(written);
      // The file is the person's own as long as it is no newer than the mark.
      markSelfWrite(written);
      if (awayRef.current) return saved.settle();
      unlistedRef.current = saved;
      setPlacing({ from: slug, saved });
      return readFolder();
    });
  }, [accept, markSelfWrite, readFolder, rewrites, unmarkSelfWrite]);
}
