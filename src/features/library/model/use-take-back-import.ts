import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import type { useTranslations } from "use-intl";

import type { SourceImportUndoReport } from "@/shared/lib/vault-folder/native-vault/tauri-library-sources";
import type { useToast } from "@/shared/ui";

import { dismissSourceCopy } from "../lib/sources/add-sources";
import { copyFailureWord } from "../lib/sources/copy-failure-word";
import { readLastImport, subscribeLastImport, takeBackImport } from "../lib/sources/last-import";

/** The import's notice, so an Undo pressed elsewhere takes it away too. */
export const IMPORT_OFFER = "sources-imported";
/** A notice names this many kept copies, then counts the rest. */
const KEPT_NAMES_SHOWN = 5;

const KEPT_WORDS = {
  "changed": "changed",
  "gone": "gone",
  "original-gone": "originalGone",
  "replaced": "replaced",
  "unremovable": "unremovable",
} as const satisfies Record<SourceImportUndoReport["kept"][number]["reason"], string>;

/** The offer to take the last import back, for the one place that shows it. */
export interface TakeBackImport {
  count: number;
  press: () => void;
}

/**
 * Offers to take the folder's last import back while `canTakeBack` holds of the copies it wrote.
 * `takeBack` reads the import as it is pressed, so a notice left standing never undoes a later one.
 */
export function useTakeBackImport({ rootPath, copyScope, canTakeBack, refresh, onTaking, t, toast }: {
  rootPath: string | null;
  /** The background copy whose line would go on telling of copies that are gone. */
  copyScope: string;
  canTakeBack: (paths: readonly string[]) => boolean;
  refresh: () => Promise<unknown>;
  /** Before the copies go, so what shows one of them can leave it. */
  onTaking: (paths: readonly string[]) => void;
  t: ReturnType<typeof useTranslations<"library">>;
  toast: ReturnType<typeof useToast>;
}): { offer: TakeBackImport | null; takeBack: () => void } {
  const last = useSyncExternalStore(subscribeLastImport, () => readLastImport(rootPath), () => null);
  const page = useRef({ refresh, onTaking });
  useEffect(() => {
    page.current = { refresh, onTaking };
  });

  const id = last?.id ?? null;
  const takeBack = useCallback(async () => {
    const pressed = readLastImport(rootPath);
    if (!rootPath || !pressed) return;
    toast.dismiss(IMPORT_OFFER);
    page.current.onTaking(pressed.paths);
    try {
      const report = await takeBackImport(rootPath, pressed.id);
      if (!report) return;
      dismissSourceCopy(copyScope);
      await page.current.refresh();
      reportTakenBack(report, t, toast);
    } catch (error) {
      toast.show(t(copyFailureWord(error) === "busy" ? "sources.takeBackBusy" : "sources.takeBackFailed"), "error");
    }
  }, [copyScope, rootPath, t, toast]);

  const isOffered = last !== null && canTakeBack(last.paths);
  const offered = useRef<string | null>(null);
  useEffect(() => {
    // The notice goes with the offer: once a page is being written from the copies, taking them back is no undo.
    if (offered.current !== null && !isOffered) toast.dismiss(IMPORT_OFFER);
    offered.current = isOffered ? id : null;
  }, [id, isOffered, toast]);

  return {
    offer: isOffered ? { count: last.paths.length, press: () => void takeBack() } : null,
    takeBack: () => void takeBack(),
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
