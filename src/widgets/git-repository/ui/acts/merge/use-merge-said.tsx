import { useEffect, useState } from "react";
import { useTranslations } from "use-intl";

import type { GitStatusResult } from "@/shared/lib/git/tauri-git";
import { lastMerge } from "@/shared/lib/git/repository/branch-acts";

import type { BranchActs } from "../../../model/use-branch-acts";
import { useRefusalWords } from "../../../model/use-refusal-words";
import type { HeadingAnswer } from "../../tree/TreeRows";
import { AnswerPress } from "../AnswerPress";

/** Whether the merge can be taken back, asked again once the branch was sent: a remote that has it stands against it. */
interface Way {
  commit: string;
  /** `null`: it can. */
  against: string | null;
}

/** What the last merge here, or the undoing of it, came to, while the branch stands where that left it. */
export function useMergeSaid(vaultPath: string, acts: BranchActs, status: Pick<GitStatusResult, "headHash" | "upstreamHash" | "branch" | "detached">): (HeadingAnswer & { answer: object }) | null {
  const t = useTranslations("atlasGit.act.merged");
  const wordsOf = useRefusalWords();
  const { said } = acts;
  /** Another branch at the same commit got nothing of it. */
  const isOf = (it: { branch: string; commit: string }) => it.commit === status.headHash && it.branch === (status.detached ? "" : (status.branch ?? ""));
  const merged = said?.kind === "merged" && isOf(said) ? said : null;
  const commit = merged?.commit ?? null;
  const [way, setWay] = useState<Way | null>(null);
  useEffect(() => {
    if (commit === null) return undefined;
    let isOver = false;
    void lastMerge(vaultPath).then((read) => {
      if (isOver || read.kind !== "ok") return;
      const { merge } = read.value;
      const why = merge?.commit === commit ? merge.against : { kind: "not-the-last" as const };
      if (why?.kind !== "found-aside") setWay({ commit, against: why === null ? null : wordsOf(why) });
    });
    return () => {
      isOver = true;
    };
  }, [vaultPath, commit, status.upstreamHash, wordsOf]);

  if (merged === null) {
    if (said?.kind !== "merge-undone" || !isOf(said)) return null;
    return { answer: said, words: t("undone"), whole: t("undone"), press: null };
  }
  const known = way?.commit === commit ? way : null;
  return {
    answer: merged,
    words: t("here"),
    whole: [t("whole", { count: merged.commits ?? 0 }), ...(known?.against ? [known.against] : [])].join(" "),
    press: known === null || known.against !== null ? null : (
      <AnswerPress className="h-7 min-h-0" waiting={acts.waits !== null} busy={acts.running === "undoMerge"} aria-label={t("undo")} onClick={() => void acts.undoMerge()}>{t("undoPress")}</AnswerPress>
    ),
  };
}
