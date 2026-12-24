import { useEffect, useRef } from "react";
import type { useTranslations } from "use-intl";

import { movedDocument, type VaultDoc } from "@/entities/docs-vault";
import { useTimeout } from "@/shared/lib/scheduling/use-timeout";
import type { useToast } from "@/shared/ui";
import { documentNotice } from "@/shared/ui/toast/document-notice";

import type { LibrarySelection } from "../library-selection";

/** What was just written is listed within this long; a file still missing after it is not coming. */
export const ARRIVAL_WAIT_MS = 4000;

const nameOf = (opened: NonNullable<LibrarySelection>) =>
  opened.kind === "wiki" ? opened.slug : opened.kind === "source" ? opened.path : null;

/**
 * A page whose file was renamed or moved outside is followed to where it stands now. Any other opened
 * page or source that is not in the folder gives the reader back to its place's home, and
 * says so once: at once when its file left while it was open, and after a wait for one that was
 * opened before the folder listed it, so the reader never stays blank.
 */
export function useOpenedGone({ opened, title, page, documents, isHeld, reading, onMoved, onGone, t, toast }: {
  opened: LibrarySelection;
  /** What the folder calls the opened thing; null while it is not listed. */
  title: string | null;
  /** The opened page's own document, for finding it again under another name. */
  page: VaultDoc | null;
  documents: readonly VaultDoc[];
  /** The page stays on screen for the words its editor holds; it goes once they are let go of. */
  isHeld: boolean;
  /** The folder is still being read, so what is missing may be on its way. */
  reading: boolean;
  onMoved: (slug: string) => void;
  onGone: () => void;
  t: ReturnType<typeof useTranslations<"library">>;
  toast: ReturnType<typeof useToast>;
}): void {
  const name = opened ? nameOf(opened) : null;
  const seenRef = useRef<{ name: string; title: string; page: VaultDoc | null } | null>(null);
  const isMissing = name !== null && title === null && !reading && !isHeld;
  const leave = () => {
    const seen = seenRef.current?.name === name ? seenRef.current : null;
    seenRef.current = null;
    const moved = seen?.page && movedDocument(seen.page, documents);
    if (moved) {
      onMoved(moved.slug);
      return;
    }
    const said = seen?.title ?? name!.slice(name!.lastIndexOf("/") + 1);
    toast.show(opened?.kind === "wiki" ? t("wikiIndex.pageGone", { title: said }) : t("sources.gone", { name: said }), "info", undefined, { offer: documentNotice(name!) });
    onGone();
  };
  useEffect(() => {
    if (name === null) seenRef.current = null;
    else if (title !== null) seenRef.current = { name, title, page };
    else if (isMissing && seenRef.current?.name === name) leave();
    // `leave` is new each render; only the folder and the opened thing decide.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMissing, name, title, page]);
  useTimeout(leave, isMissing ? { after: ARRIVAL_WAIT_MS } : null);
}
