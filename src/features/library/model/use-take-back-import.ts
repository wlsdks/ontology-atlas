import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import type { useTranslations } from "use-intl";

import type { SourceImportUndoReport } from "@/shared/lib/vault-folder/native-vault/tauri-library-sources";
import type { useToast } from "@/shared/ui";

import { dismissSourceCopy } from "../lib/sources/add-sources";
import { copyFailureWord } from "../lib/sources/copy-failure-word";
import { readLastImport, subscribeLastImport, takeBackImport } from "../lib/sources/last-import";

/** The name of one import's notice, so whatever ends its offer takes that notice away and no other. */
export const importOfferOf = (importId: string) => `sources-imported:${importId}`;
/** A notice names this many kept copies, then counts the rest. */
const KEPT_NAMES_SHOWN = 5;

const KEPT_WORDS = {
  "changed": "changed",
  "gone": "gone",
  "original-gone": "originalGone",
  "original-changed": "originalChanged",
  "replaced": "replaced",
  "unremovable": "unremovable",
} as const satisfies Record<SourceImportUndoReport["kept"][number]["reason"], string>;

/** The offer to take the last import back, for the one place that shows it. */
export interface TakeBackImport {
  count: number;
  press: () => void;
}

/** Undo for the notice of one import; none once a later import, another folder or a page in the making took its place. */
export type NoticeUndo = (rootPath: string, importId: string) => (() => void) | undefined;

/**
 * Offers to take the folder's last import back while `canTakeBack` holds of the copies it wrote.
 * Each press names its own import and asks again whether it may still go, so a notice left standing
 * never takes back a later import, another folder's, or a source a page is being written from.
 */
export function useTakeBackImport({ rootPath, copyScope, canTakeBack, refresh, onTaking, t, toast }: {
  rootPath: string | null;
  /** The background copy whose line would go on telling of copies that are gone. */
  copyScope: string;
  canTakeBack: (paths: readonly string[]) => boolean;
  refresh: () => Promise<unknown>;
  /** Before the copies go, so what shows one of them can leave it. */
  onTaking?: (paths: readonly string[]) => void;
  t: ReturnType<typeof useTranslations<"library">>;
  toast: ReturnType<typeof useToast>;
}): { offer: TakeBackImport | null; noticeUndo: NoticeUndo } {
  const last = useSyncExternalStore(subscribeLastImport, () => readLastImport(rootPath), () => null);
  const page = useRef({ rootPath, canTakeBack, refresh, onTaking, toast });
  useEffect(() => {
    page.current = { rootPath, canTakeBack, refresh, onTaking, toast };
  });

  /** The import when it may go now, by what the screen shows now. */
  const standing = useCallback((root: string, importId: string) => {
    const held = page.current.rootPath === root ? readLastImport(root) : null;
    return held?.id === importId && page.current.canTakeBack(held.paths) ? held : null;
  }, []);
  const takeBack = useCallback(async (root: string, importId: string) => {
    const pressed = standing(root, importId);
    if (!pressed) return;
    page.current.onTaking?.(pressed.paths);
    let report: SourceImportUndoReport | null;
    try {
      report = await takeBackImport(root, importId);
    } catch (error) {
      toast.show(t(copyFailureWord(error) === "busy" ? "sources.takeBackBusy" : "sources.takeBackFailed"), "error");
      return;
    }
    if (!report) return;
    dismissSourceCopy(copyScope);
    reportTakenBack(report, t, toast);
    // The copies are gone whether or not the folder could be read again.
    await page.current.refresh().catch(() => toast.show(t("localCompile.refreshFailed"), "error"));
  }, [copyScope, standing, t, toast]);
  const noticeUndo = useCallback<NoticeUndo>(
    (root, importId) => (standing(root, importId) ? () => void takeBack(root, importId) : undefined),
    [standing, takeBack],
  );

  const offered = rootPath !== null && last !== null && canTakeBack(last.paths) ? last : null;
  const offeredId = offered?.id ?? null;
  // The notice goes with its offer: with a later import, another folder, a page being written, or this screen.
  useEffect(() => {
    if (offeredId === null) return undefined;
    // `useToast` answers another object at every render; one in the list below would end the notice at once.
    return () => page.current.toast.dismiss(importOfferOf(offeredId));
  }, [offeredId, rootPath]);

  return {
    offer: offered && rootPath !== null ? { count: offered.paths.length, press: () => void takeBack(rootPath, offered.id) } : null,
    noticeUndo,
  };
}

/** What was taken back, and each copy that stayed by its name with the reason. */
function reportTakenBack({ removed, kept }: SourceImportUndoReport, t: ReturnType<typeof useTranslations<"library">>, toast: ReturnType<typeof useToast>): void {
  if (kept.length === 0) {
    toast.show(t("sources.takenBack", { count: removed.length }), "success");
    return;
  }
  const named = kept.slice(0, KEPT_NAMES_SHOWN).map((one) => `${one.relativePath.split("/").pop()}: ${t(`sources.kept.${KEPT_WORDS[one.reason]}`)}`);
  const more = kept.length - named.length;
  toast.show(
    removed.length > 0 ? t("sources.takenBackExcept", { count: removed.length, kept: kept.length }) : t("sources.takenBackNone", { count: kept.length }),
    "warning",
    undefined,
    { description: [...named, ...(more > 0 ? [`+${more}`] : [])].join(" · ") },
  );
}
