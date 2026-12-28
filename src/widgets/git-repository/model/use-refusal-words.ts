import { useCallback } from "react";
import { useTranslations } from "use-intl";

import type { FailureLookup } from "@/shared/lib/failures/failure-code";
import type { BranchRefusal } from "@/shared/lib/git/repository/branch-acts";

import { folderNameOf } from "../lib/looked-at";

/** A sentence names this many files and counts the rest. */
const FILES_NAMED = 5;

export function useNamedFiles(most = FILES_NAMED): (files: readonly string[]) => string {
  const t = useTranslations("atlasGit.refused");
  return useCallback((files) => t("files", { name: files.slice(0, most).join(", "), more: Math.max(0, files.length - most) }), [t, most]);
}

/** Each unfinished act as the messages name it. */
const OPERATION = { merge: "merge", "cherry-pick": "cherryPick", revert: "revert", rebase: "rebase", patches: "patches", bisect: "bisect" } as const;
const NOT_STASHABLE = { "hidden-edit": "hiddenEdit", "only-announced": "onlyAnnounced", "in-place-of-committed": "inPlaceOfCommitted" } as const;

/** One branch's name would be a folder in the other's, which Git cannot keep. */
const isFolderOf = (one: string, other: string) => other.toLowerCase().startsWith(`${one.toLowerCase()}/`);

/** What a press found of an earlier one is a notice of its own (`found-aside.ts`). */
export type SaidRefusal = Exclude<BranchRefusal, { kind: "found-aside" }>;

/** Why an act on branches or stashes changed nothing, each reason in words of its own, with the files or the branch it is about. `asked`: the name a new branch was to have. */
export function useRefusalWords(): (why: SaidRefusal, asked?: string) => string {
  const t = useTranslations("atlasGit.refused");
  const named = useNamedFiles();
  return useCallback(
    (why, asked = "") => {
      switch (why.kind) {
        case "moved":
          return why.now.branch === null ? t("movedAlone") : t("moved", { branch: why.now.branch });
        case "already-here":
          return t("alreadyHere", { branch: why.branch });
        case "open-elsewhere":
          return t("openElsewhere", { branch: why.branch, folder: folderNameOf(why.folder) });
        case "in-way":
          return why.ignored.length > 0 ? t("inWayIgnored", { files: named(why.ignored) }) : t("inWay", { files: named([...why.changed, ...why.new]) });
        case "clash":
          return t("clash", { files: named(why.files) });
        case "name-taken":
          return t(isFolderOf(asked, why.branch) || isFolderOf(why.branch, asked) ? "nameInWay" : "nameTaken", { branch: why.branch });
        case "name-not-allowed":
          return /\s/.test(why.name) ? t("nameHasSpace") : t("nameNotAllowed", { name: why.name });
        case "unfinished":
          return t(`unfinished.${OPERATION[why.operation]}`);
        case "unsettled":
          return t("unsettled", { files: named(why.files) });
        case "filtered":
          return t("filtered", { files: named(why.files) });
        case "not-stashable":
          return t(NOT_STASHABLE[why.because], { files: named(why.files) });
        case "converted":
          return t("converted", { files: named(why.files) });
        case "being-written":
          return t("beingWritten", { files: named(why.files) });
        case "marked":
          return t("marked", { files: named(why.files) });
        case "unmovable":
          return t("unmovable", { files: named(why.files) });
        case "staged-here":
          return t("stagedHere", { files: named(why.files) });
        case "not-fetched":
          return t("notFetched", { files: named(why.files) });
        case "branch-gone":
          return t("branchGone", { branch: why.branch });
        case "commit-gone":
          return t("commitGone", { commit: why.commit.slice(0, 7) });
        case "stash-gone":
          return t("stashGone", { stash: why.stash.slice(0, 7) });
        case "no-commit":
          return t("noCommit");
        case "nothing-to-stash":
          return t("nothingToStash");
        case "locked":
          return t("locked", { file: why.file });
      }
    },
    [t, named],
  );
}

/** Why an act failed before it changed anything, where that is about no file or branch. */
export function useFailureWords(lookup: FailureLookup): (code: string) => string {
  const t = useTranslations("atlasGit");
  // Elsewhere `act-busy` speaks of a change of this Atlas; here it may be another one's.
  return useCallback((code) => (code === "act-busy" ? t("refused.busy") : (lookup(code) ?? t("act.unknown"))), [t, lookup]);
}
