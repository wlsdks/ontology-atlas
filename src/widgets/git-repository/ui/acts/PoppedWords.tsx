import { useTranslations } from "use-intl";

import type { BranchSaid } from "../../model/branch-acts";
import type { BranchActs } from "../../model/use-branch-acts";
import { AnswerPress } from "./AnswerPress";

/** In the row over the changed files, in place of their number: a stash came back among them, and can go away again. */
export function PoppedWords({ said, acts }: { said: Extract<BranchSaid, { kind: "popped" }>; acts: BranchActs }) {
  const { stash } = acts;
  const t = useTranslations("atlasGit.act");
  return (
    <>
      <p role="status" data-testid="git-popped" className="min-w-0 flex-1 truncate text-body text-[color:var(--color-text-primary)]">{t("popped", { count: said.files })}</p>
      {/* One that is still on the list would be there twice. */}
      {said.kept || stash === null ? null : <AnswerPress className="h-7 min-h-0" waiting={acts.waits !== null} busy={acts.running === "stash"} onClick={() => void stash(said.message)}>{t("stashAgain")}</AnswerPress>}
    </>
  );
}
