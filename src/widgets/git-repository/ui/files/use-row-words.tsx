import { useCallback, type ReactNode } from "react";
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
  /** The same without its first word, for a column with no room for it. */
  shortReason: string | null;
  /** What happened to the file, where its lines alone do not say it. */
  happened: string | null;
  /** What stands where a file has no lines to count. With `whole` it may be cut at half the row; without, never. */
  instead: { words: ReactNode; whole?: string } | null;
}

export const NO_WORDS: RowWords = { reason: null, shortReason: null, happened: null, instead: null };

const code = (chunks: ReactNode) => <span className="font-mono">{chunks}</span>;
/** A link's target, of any length: cut from its front, since its end tells it apart. */
const cutCode = (chunks: ReactNode) => (
  <span className="min-w-0 truncate font-mono [direction:rtl]">
    <bdi dir="ltr">{chunks}</bdi>
  </span>
);

/** What one changed file says of itself, in its row and in its heading over the lines. */
export function useRowWords() {
  const t = useTranslations("atlasGit");
  const locale = useLocale();
  return useCallback(
    (row: GitChangedRow, state: { ticked: boolean; late: boolean; stale: boolean; atFinish?: boolean }): RowWords => {
      const size = row.bytes === null ? "" : fileSize(row.bytes, locale);
      const leftOutFor = (why: NonNullable<GitChangedRow["leftOut"]>): string => {
        switch (why) {
          case "secret":
            return t("files.secretShort");
          case "partlyStaged":
            return t("files.partlyStagedShort");
          case "staged":
            return t("files.stagedShort");
          case "tooLarge":
            return t("files.tooLargeShort", { size: fileSize(LARGE_FILE_BYTES, locale) });
        }
      };
      const reason = (): string | null => {
        if (state.stale) return t("files.changedSince");
        if (row.noTick) {
          const words = NO_TICK_WORDS[row.noTick];
          return words && t(`files.${words}`);
        }
        // Its end says that it is left out, so only what it is stands here.
        if (state.atFinish) return row.leftOut === "secret" || row.leftOut === "tooLarge" ? leftOutFor(row.leftOut) : null;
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
      const shortReason = (): string | null => {
        if (state.stale || state.ticked || state.atFinish || row.noTick) return null;
        return row.leftOut && leftOutFor(row.leftOut);
      };
      const instead = (): RowWords["instead"] => {
        if (row.noTick) return null;
        if (row.leftOut === "tooLarge") return { words: size };
        switch (row.kind) {
          case "image":
            return { words: t("files.image", { size }) };
          case "binary":
            return { words: t("files.binary", { size }) };
          case "lfs":
            return { words: t("files.lfs", { size }) };
          case "permissions":
            return { words: t("files.permissions") };
          case "link":
            return row.target === null ? null : { words: t.rich("files.link", { target: row.target, code: cutCode }), whole: row.target };
          case "submodule":
            return row.submodule?.from && row.submodule.to
              ? { words: t.rich("files.submodule", { from: row.submodule.from, to: row.submodule.to, code }) }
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
      return { reason: reason(), shortReason: shortReason(), happened: words === null ? happened() : null, instead: words };
    },
    [t, locale],
  );
}
