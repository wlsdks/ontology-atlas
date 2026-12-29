import type { ReactElement, ReactNode } from "react";
import { useTranslations } from "use-intl";

import { FormSentence } from "@/features/commit-author";
import type { GitFinishAnswer } from "@/shared/lib/git/repository/merge";
import { gitErrorMessage } from "@/shared/lib/git/tauri-git";
import { useFailureLookup } from "@/shared/lib/failures/use-failure-sentence";

import { firstAndMore } from "../../lib/file-names";
import type { CommitSaid } from "../../model/next-commit";
import { useFileNames } from "../use-file-names";
import { GitsWords } from "./GitsWords";

/** Whether the press made no commit and has something to say here; an empty subject and a missing name say it in their own fields. */
export function isRefusal(said: CommitSaid): boolean {
  if (said.kind === "failed") return true;
  // No merge is stopped any more: the screen read again shows that by itself.
  if (said.answer.state === "changed" && said.answer.paths.length === 0) return false;
  return !["committed", "noSubject", "noIdentity", "operation"].includes(said.answer.state);
}

/** Why the press made no commit. `readAgain` stands while the page still shows an earlier state of a file. */
export function CommitRefused({ said, branch, readAgain = null }: { said: CommitSaid; branch: string | null; readAgain?: ReactNode }): ReactElement | null {
  const t = useTranslations("atlasGit");
  const lookup = useFailureLookup();
  const namesIn = useFileNames();
  if (said.kind === "failed") return <FormSentence ink="warning">{gitErrorMessage(said.error, lookup)}</FormSentence>;
  const answer: GitFinishAnswer = said.answer;
  switch (answer.state) {
    case "refused":
      return (
        <div className="pt-1">
          <p className="text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-status-warning)]">{t("commitRefused.title")}</p>
          <GitsWords lines={answer.output} />
        </div>
      );
    case "changed":
      return <FormSentence ink="warning" title={answer.paths.join("\n")} press={readAgain}>{t("commit.changedSince", firstAndMore(answer.paths))}</FormSentence>;
    case "notReady":
      return (
        <FormSentence ink="warning" title={answer.paths.join("\n")}>
          {t("merge.notReady", { names: namesIn(answer.paths) })}
        </FormSentence>
      );
    case "notAllowed": {
      const paths = answer.files.map((file) => file.path);
      return <FormSentence ink="warning" title={paths.join("\n")}>{t("commit.notAllowed", firstAndMore(paths))}</FormSentence>;
    }
    case "branchMoved":
      // On no branch, that stands instead.
      return branch === null ? null : <FormSentence ink="warning">{t("commit.branchMoved", { shown: said.branch ?? "", branch })}</FormSentence>;
    case "locked":
      return <FormSentence ink="warning">{t("commit.locked")}</FormSentence>;
    case "stopped":
      return <FormSentence>{t("commit.stopped")}</FormSentence>;
    case "committed":
    case "noSubject":
    case "noIdentity":
    case "operation":
      return null;
  }
}
