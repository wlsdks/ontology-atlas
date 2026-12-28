import { useCallback } from "react";
import { useTranslations } from "use-intl";

import type { MergeCounts, MergeFrom, MergeLooked } from "@/shared/contract/branch-acts";
import type { FailureLookup } from "@/shared/lib/failures/failure-code";
import { countForMerge, lookAtMerge } from "@/shared/lib/git/repository/branch-acts";

import type { MergeAnswer, MergeAsked } from "../ui/acts/merge/merge-asked";
import { stopCommit } from "./commit-press";
import type { BranchActs, MergeRefused } from "./use-branch-acts";
import { folderMemory } from "./folder-memory";
import { refreshChangedFileCount } from "./use-changed-file-count";
import { useFailureWords, useRefusalWords, type SaidRefusal } from "./use-refusal-words";

/** The branch a person wants merged, as a row names it. */
export interface MergeSource {
  name: string;
  from: MergeFrom;
}

interface MergeState {
  /** The question that stands; each press has another `id`, so the answer to one that was left is dropped. */
  asked: { id: number; source: MergeSource; mine: string; uncommitted: number; counts: MergeCounts | null; looked: MergeLooked | null; answer: MergeAnswer; isMerging: boolean; isHidden: boolean } | null;
}

const merges = folderMemory<MergeState>("git-merge", { asked: null });
let presses = 0;

/** Merging a branch into the checked-out one: always asked first, from a look at both. */
export function useMerge({ vaultPath, mine, uncommitted, acts, failureLookup }: {
  vaultPath: string | null;
  /** The checked-out branch, or its commit where it stands alone. */
  mine: string;
  uncommitted: number;
  acts: Pick<BranchActs, "waits" | "merge">;
  failureLookup: FailureLookup;
}) {
  const t = useTranslations("atlasGit.act");
  const wordsOf = useRefusalWords();
  const failureWords = useFailureWords(failureLookup);
  const folder = vaultPath ?? "";
  const [{ asked }, change] = merges.use(folder);

  /** What the band and the window say of a merge that cannot be. */
  const refusalWords = (why: NonNullable<MergeCounts["against"]>): string => (why.kind === "found-aside" ? t("found.title") : wordsOf(why satisfies SaidRefusal));
  const blockedBy = (against: NonNullable<MergeLooked["against"]>): MergeAnswer => {
    if (against.kind === "not-foreseen") return { kind: "unknown", says: wordsOf(against), canLookAgain: against.because.kind === "too-long" };
    if (against.kind === "in-way") {
      const files = [...against.changed, ...against.new];
      // A commit takes no file that Git ignores.
      return against.ignored.length > 0 ? { kind: "blocked", files: [], says: wordsOf(against) } : { kind: "blocked", files, says: t("blockedCommitBody", { count: files.length }) };
    }
    if (against.kind === "left-by-merge") return { kind: "blocked", files: against.files, says: t("leftByMergeBody", { count: against.files.length }), canLookAgain: true };
    if (against.kind === "edits-aside") return { kind: "blocked", files: [], says: wordsOf(against), putsAside: true };
    return { kind: "blocked", files: [], says: refusalWords(against), needsName: against.kind === "no-identity" };
  };
  const answerOf = ({ brings, against }: MergeLooked): MergeAnswer => {
    if (brings.kind === "not-known") return blockedBy({ kind: "not-foreseen", because: brings.because });
    if (against !== null) return blockedBy(against);
    if (brings.kind !== "merge") return { kind: "clean" };
    const { conflicts, undecided } = brings;
    if (conflicts.total > 0) return { kind: "clash", files: conflicts.names, unlisted: conflicts.total - conflicts.names.length, undecided: undecided.total };
    if (undecided.total > 0) return { kind: "undecided", files: undecided.names, unlisted: undecided.total - undecided.names.length };
    return { kind: "clean" };
  };

  /** Changes the question of that press, while it is the one that stands. */
  const standAs = (id: number, part: Partial<NonNullable<MergeState["asked"]>>) => {
    const now = merges.of(folder).asked;
    if (now?.id === id) change({ asked: { ...now, ...part } });
  };
  const lookFor = async (id: number, source: MergeSource) => {
    // Another look is asked for after files were seen to, and the window counts them.
    void refreshChangedFileCount(folder);
    const looked = await lookAtMerge(folder, source.from);
    if (looked.kind === "ok") standAs(id, { looked: looked.value, answer: answerOf(looked.value), isMerging: false });
    else standAs(id, { answer: { kind: "unknown", says: failureWords(looked.failure.code), canLookAgain: true }, isMerging: false });
  };
  const ask = (source: MergeSource, known: MergeCounts | null = null) => {
    if (!vaultPath) return;
    const running = merges.of(folder).asked;
    // One merges behind a closed window: that is what there is to see.
    if (running?.isMerging) return standAs(running.id, { isHidden: false });
    const id = (presses += 1);
    const stand = (part: Partial<NonNullable<MergeState["asked"]>>) => standAs(id, part);
    const start = { id, source, mine, uncommitted, counts: known, looked: null, isMerging: false, isHidden: false };
    if (acts.waits !== null) return change({ asked: { ...start, answer: { kind: "blocked", files: [], says: t(`waits.${acts.waits}`) } } });
    change({ asked: { ...start, answer: { kind: "looking" } } });
    if (known === null) void countForMerge(folder, source.from).then((counted) => counted.kind === "ok" && stand({ counts: counted.value }));
    void lookFor(id, source);
  };

  /** Of a press that was refused: what the look said no longer holds, so another look is offered. */
  const refusedAs = (refused: Exclude<MergeRefused, { kind: "found-aside" }>): MergeAnswer => {
    if (refused.kind === "waits") return { kind: "blocked", files: [], says: t(`waits.${refused.wait}`), canLookAgain: true };
    const answer = blockedBy(refused.why);
    return answer.kind === "blocked" || answer.kind === "unknown" ? { ...answer, canLookAgain: true } : answer;
  };
  const go = async () => {
    if (asked === null || asked.looked === null || asked.isMerging) return;
    const { id, source, looked, answer } = asked;
    standAs(id, { isMerging: true, uncommitted });
    const refused = await acts.merge({ source, looked, atConflict: answer.kind === "clash" || answer.kind === "undecided" ? "stop-there" : "refuse" });
    // The edits are in Stashes now, so the window goes on to the merge it was opened for.
    if (refused?.kind === "found-aside" && answer.kind === "blocked" && answer.putsAside) return lookFor(id, source);
    if (refused !== null && refused.kind !== "found-aside") standAs(id, { isMerging: false, isHidden: false, looked: null, answer: refusedAs(refused) });
    else if (merges.of(folder).asked?.id === id) change({ asked: null });
  };

  const shown = ((): MergeAsked | null => {
    if (asked === null || asked.isHidden) return null;
    const { source, counts, looked, answer } = asked;
    const commits = looked?.commits ?? counts?.commits ?? null;
    const leftFrom = counts?.leftFrom;
    return {
      theirs: source.name,
      mine: asked.mine,
      isTheirsFromMine: leftFrom === "here" ? true : leftFrom === "elsewhere" ? false : null,
      brings: commits === null || commits === 0 ? null : { commits, files: looked !== null && "files" in looked.brings ? looked.brings.files : null },
      // A merge under way writes files of its own.
      uncommitted: asked.isMerging ? asked.uncommitted : uncommitted,
      answer,
      isMerging: asked.isMerging,
    };
  })();
  return {
    asked: shown,
    ask,
    again: () => asked !== null && ask(asked.source, asked.counts),
    go,
    /** Ends a merge under way, as a commit is ended: what became of it is its answer. */
    stop: useCallback(() => stopCommit(folder), [folder]),
    /** A merge under way goes on without the window. */
    cancel: useCallback(() => {
      const now = merges.of(folder).asked;
      change({ asked: now?.isMerging ? { ...now, isHidden: true } : null });
    }, [change, folder]),
  };
}
