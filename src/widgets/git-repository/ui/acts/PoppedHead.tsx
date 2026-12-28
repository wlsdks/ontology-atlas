import { useTranslations } from "use-intl";

import type { BranchSaid } from "../../model/branch-acts";
import type { BranchActs } from "../../model/use-branch-acts";
import { PlaceHead } from "../PlaceHead";
import { AnswerPress } from "./AnswerPress";

/** Over the changed files: a stash came back among them, and can go away again. */
export function PoppedHead({ said, acts }: { said: Extract<BranchSaid, { kind: "popped" }>; acts: BranchActs }) {
  const t = useTranslations("atlasGit.act");
  return (
    <PlaceHead
      kind="changes"
      name={t("popped", { count: said.files })}
      facts={said.kept ? t(`kept.${said.kept}`) : t("poppedNote")}
      isAnswer
      // One that is still on the list would be there twice.
      press={said.kept ? undefined : <AnswerPress waiting={acts.waits !== null} busy={acts.running === "stash"} onClick={() => void acts.stash(said.message)}>{t("stashAgain")}</AnswerPress>}
    />
  );
}
