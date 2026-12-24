import { useCallback, type Dispatch, type SetStateAction } from "react";
import type { useTranslations } from "use-intl";

import { buildHumanPage, createWikiFile, deleteWikiFile } from "@/features/library";
import type { useFailureSentence } from "@/shared/lib/failures/use-failure-sentence";
import { ChangedOnDiskError } from "@/shared/lib/vault-folder/native-vault/changed-on-disk";
import type { useToast } from "@/shared/ui";
import { documentNotice } from "@/shared/ui/toast/document-notice";

import type { LibrarySelection } from "../library-selection";
import { listedSlug } from "./existing-page";

/**
 * Starts a page a person writes by hand, from a title. Resolves false when nothing was written;
 * a title that already names a page opens that page instead. The toast offers Undo, which deletes
 * the file again.
 */
export function useNewWikiPage({
  t, toast, failureSentence, handle, knownSlugs, markSelfWrite, unmarkSelfWrite, setSelected, writeOnOpen,
}: {
  t: ReturnType<typeof useTranslations<"library">>;
  toast: ReturnType<typeof useToast>;
  failureSentence: ReturnType<typeof useFailureSentence>;
  handle: FileSystemDirectoryHandle | null;
  knownSlugs: Set<string>;
  markSelfWrite: (slug: string) => void;
  unmarkSelfWrite: (slug: string) => void;
  setSelected: Dispatch<SetStateAction<LibrarySelection>>;
  /** Opens a page in the editor once the folder lists it. */
  writeOnOpen: (slug: string) => void;
}) {
  return useCallback(
    async (title: string) => {
      if (!handle) return false;
      const page = buildHumanPage({ title, now: new Date() });
      // The dialog names an existing page before the press; this covers a file that arrived since.
      const existing = listedSlug(page.slug, knownSlugs);
      if (existing !== null) {
        setSelected({ kind: "wiki", slug: existing });
        return true;
      }
      const about = { offer: documentNotice(page.slug) };
      let reserved = false;
      try {
        markSelfWrite(page.slug);
        reserved = true;
        if (!await createWikiFile(handle, page.path, page.text)) throw new Error(`Document already exists: "${page.slug}"`);
        writeOnOpen(page.slug);
        setSelected({ kind: "wiki", slug: page.slug });
        toast.show(
          t("wiki.newPageDone"),
          "success",
          {
            label: t("wiki.undo"),
            onClick: () => {
              void deleteWikiFile(handle, page.path, page.text).then(
                () => {
                  setSelected((current) => (current?.kind === "wiki" && current.slug === page.slug ? null : current));
                  toast.show(t("wiki.undone", { page: title }), "success", undefined, about);
                },
                (error: unknown) =>
                  toast.show(t(error instanceof ChangedOnDiskError ? "wiki.undoChanged" : "wiki.undoFailed"), "error", undefined, about),
              );
            },
          },
          { ...about, description: title },
        );
        return true;
      } catch (err) {
        if (reserved) unmarkSelfWrite(page.slug);
        toast.show(failureSentence(err, t("wiki.newPageFailed")).sentence, "error", undefined, about);
        return false;
      }
    },
    [failureSentence, handle, knownSlugs, markSelfWrite, setSelected, t, toast, unmarkSelfWrite, writeOnOpen],
  );
}
