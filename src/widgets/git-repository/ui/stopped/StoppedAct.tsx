import { useTranslations } from "use-intl";

import { FormSentence } from "@/features/commit-author";
import type { GitOperation } from "@/shared/lib/git/tauri-git";
import type { GitStopped } from "@/shared/lib/git/repository/merge";

import { CopyCommands } from "./CopyCommands";
import { StoppedTitle } from "./StoppedTitle";

const NAMES: Record<Exclude<GitOperation, "merge">, "rebase" | "cherryPick" | "revert" | "bisect" | "patches"> = {
  rebase: "rebase",
  "cherry-pick": "cherryPick",
  revert: "revert",
  bisect: "bisect",
  patches: "patches",
};

/** A rebase and the like: Atlas names it and gives the commands of a terminal that go on or end it. */
export function StoppedAct({ stopped, operation }: { stopped: GitStopped; operation: Exclude<GitOperation, "merge"> }) {
  const t = useTranslations("atlasGit");
  const ends = stopped.commands.length - 1;
  return (
    <div data-testid="git-stopped" className="pb-3">
      <StoppedTitle>{t("stopped.title", { operation: t(`stopped.operation.${NAMES[operation]}`) })}</StoppedTitle>
      <div className="mt-1">
        <FormSentence>{t(stopped.onlyList ? "stopped.leftOver" : stopped.files.length > 0 ? "stopped.bodyConflicts" : "stopped.body")}</FormSentence>
      </div>
      <CopyCommands
        className="mt-4"
        commands={stopped.commands.map((command, index) => ({
          command,
          label: t(index < ends ? "stopped.copyContinue" : stopped.onlyList ? "stopped.copyQuit" : "stopped.copyAbort"),
        }))}
      />
    </div>
  );
}
