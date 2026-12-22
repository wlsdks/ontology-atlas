import { useCallback } from "react";
import { useLocale, useTranslations } from "use-intl";

import type { GitChangedRow, GitNoTick } from "@/shared/lib/git/repository/changes";

import { fileSize } from "../../lib/file-size";

/** Rust leaves out a file above this; the row names the limit. */
const LARGE_FILE_BYTES = 50_000_000;

/** The short words of a file that has no tick; a conflict's stand over the list instead. */
const NO_TICK_WORDS: Record<GitNoTick, "removedKeptShort" | "ownRepository" | "terminalShort" | null> = {
  conflict: null,
  removedKept: "removedKeptShort",
  ownRepository: "ownRepository",
  filter: "terminalShort",
  letterCase: "terminalShort",
  sparse: "terminalShort",
  lineEnds: "terminalShort",
};

export interface RowWords {
  /** Why it stands as it does, in its folder's place. */
  reason: string | null;
  /** What happened to the file, where its lines alone do not say it. */
  happened: string | null;
  /** What stands where a file has no lines to count. */
  instead: string | null;
}

/** What one changed file says of itself, in its row and in its heading over the lines. */
export function useRowWords() {
  const t = useTranslations("atlasGit");
  const locale = useLocale();
  return useCallback(
    (row: GitChangedRow, state: { ticked: boolean; late: boolean; stale: boolean }): RowWords => {
      const size = row.bytes === null ? "" : fileSize(row.bytes, locale);
      const reason = (): string | null => {
        if (state.stale) return t("files.changedSince");
        if (row.noTick) {
          const words = NO_TICK_WORDS[row.noTick];
          return words && t(`files.${words}`);
        }
        if (state.ticked) return row.leftOut === "partlyStaged" ? t("files.partlyStagedTicked") : null;
        switch (row.leftOut) {
          case "secret":
            return t("files.secretLeftOut");
          case "partlyStaged":
            return t("files.partlyStaged");
          case "staged":
            return t("files.staged");
          case "tooLarge":
            return t("files.tooLarge", { size: fileSize(LARGE_FILE_BYTES, locale) });
          case null:
            return state.late ? t("files.newSince") : null;
        }
      };
      const instead = (): string | null => {
        if (row.noTick) return null;
        if (row.leftOut === "tooLarge") return size;
        switch (row.kind) {
          case "image":
            return t("files.image", { size });
          case "binary":
            return t("files.binary", { size });
          case "lfs":
            return t("files.lfs", { size });
          case "permissions":
            return t("files.permissions");
          case "link":
            return row.target === null ? null : t("files.link", { target: row.target });
          case "submodule":
            return row.submodule?.from && row.submodule.to
              ? t("files.submodule", { from: row.submodule.from, to: row.submodule.to })
              : null;
          case "text":
            return null;
        }
      };
      const happened = (): string | null => {
        if (row.noTick || row.leftOut === "secret") return null;
        if (row.change === "added") return t("docReaderFileNew");
        if (row.change === "deleted") return t("docReaderFileDeleted");
        return row.change === "renamed" ? t("docReaderFileRenamed") : null;
      };
      const words = instead();
      return { reason: reason(), happened: words === null ? happened() : null, instead: words };
    },
    [t, locale],
  );
}
