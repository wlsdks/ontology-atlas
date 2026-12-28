import { useCallback } from "react";
import { useTranslations } from "use-intl";

import type { MergeCounts, MergeFrom, MergeLooked } from "@/shared/contract/branch-acts";
import type { FailureLookup } from "@/shared/lib/failures/failure-code";
import { countForMerge, lookAtMerge } from "@/shared/lib/git/repository/branch-acts";

import type { MergeAnswer, MergeAsked } from "../ui/acts/merge/merge-asked";
import type { ActWait } from "./branch-acts";
import { folderMemory } from "./folder-memory";
import { useFailureWords, useRefusalWords, type SaidRefusal } from "./use-refusal-words";

/** The branch a person wants merged, as a row names it. */
export interface MergeSource {
  name: string;
  from: MergeFrom;
}

interface MergeState {
  /** The question that stands; each press has another `id`, so the answer to one that was left is dropped. */
  asked: { id: number; source: MergeSource; mine: string; uncommitted: number; counts: MergeCounts | null; looked: MergeLooked | null; answer: MergeAnswer } | null;
}

const merges = folderMemory<MergeState>("git-merge", { asked: null });
let presses = 0;

/** Merging a branch into the checked-out one: always asked first, from a look at both. */
export function useMerge({ vaultPath, mine, uncommitted, waits, failureLookup }: {
  vaultPath: string | null;
  /** The checked-out branch, or its commit where it stands alone. */
  mine: string;
  uncommitted: number;
  waits: ActWait | null;
  failureLookup: FailureLookup;
}) {
  const t = useTranslations("atlasGit.act");
  const wordsOf = useRefusalWords();
  const failureWords = useFailureWords(failureLookup);
  const folder = vaultPath ?? "";
  const [{ asked }, change] = merges.use(folder);

  /** What the band and the window say of a merge that cannot be. */
  const refusalWords = (why: NonNullable<MergeCounts["against"]>): string => (why.kind === "found-aside" ? t("found.title") : wordsOf(why satisfies SaidRefusal));
  const answerOf = ({ brings, against }: MergeLooked): MergeAnswer => {
    if (brings.kind === "not-known") {
      const { because } = brings;
      return { kind: "unknown", says: wordsOf({ kind: "not-foreseen", because }), canLookAgain: because.kind === "too-long" };
    }
    if (against?.kind === "in-way") {
      const files = [...against.changed, ...against.new];
      // A commit takes no file that Git ignores.
      return against.ignored.length > 0 ? { kind: "blocked", files: [], says: wordsOf(against) } : { kind: "blocked", files, says: t("blockedCommitBody", { count: files.length }) };
    }
    if (against !== null) return { kind: "blocked", files: [], says: refusalWords(against), needsName: against.kind === "no-identity" };
    if (brings.kind !== "merge") return { kind: "clean" };
    const { conflicts, undecided } = brings;
    if (conflicts.total > 0) return { kind: "clash", files: conflicts.names, unlisted: conflicts.total - conflicts.names.length, undecided: undecided.total };
    if (undecided.total > 0) return { kind: "undecided", files: undecided.names, unlisted: undecided.total - undecided.names.length };
    return { kind: "clean" };
  };

  const ask = (source: MergeSource, known: MergeCounts | null = null) => {
    if (!vaultPath) return;
    const id = (presses += 1);
    const stand = (part: Partial<NonNullable<MergeState["asked"]>>) => {
      const now = merges.of(folder).asked;
      if (now?.id === id) change({ asked: { ...now, ...part } });
    };
    const start = { id, source, mine, uncommitted, counts: known, looked: null };
    if (waits !== null) return change({ asked: { ...start, answer: { kind: "blocked", files: [], says: t(`waits.${waits}`) } } });
    change({ asked: { ...start, answer: { kind: "looking" } } });
    if (known === null) void countForMerge(folder, source.from).then((counted) => counted.kind === "ok" && stand({ counts: counted.value }));
    void lookAtMerge(folder, source.from).then((looked) => {
      if (looked.kind === "ok") stand({ looked: looked.value, answer: answerOf(looked.value) });
      else stand({ answer: { kind: "unknown", says: failureWords(looked.failure.code), canLookAgain: true } });
    });
  };

  const shown = ((): MergeAsked | null => {
    if (asked === null) return null;
    const { source, counts, looked, answer } = asked;
    const commits = looked?.commits ?? counts?.commits ?? null;
    const leftFrom = counts?.leftFrom;
    return {
      theirs: source.name,
      mine: asked.mine,
      isTheirsFromMine: leftFrom === "here" ? true : leftFrom === "elsewhere" ? false : null,
      brings: commits === null || commits === 0 ? null : { commits, files: looked !== null && "files" in looked.brings ? looked.brings.files : null },
      uncommitted: asked.uncommitted,
      answer,
    };
  })();
  return {
    asked: shown,
    ask,
    again: () => asked !== null && ask(asked.source, asked.counts),
    cancel: useCallback(() => change({ asked: null }), [change]),
  };
}
