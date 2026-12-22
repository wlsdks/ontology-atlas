import { useTranslations } from "use-intl";

import type { CommitName } from "../../model/use-commit-name";
import { FormSentence, SentencePress } from "./FormSentence";

/** Whose name the next commit carries, said before the press where it may be the wrong one. */
export function CommitNameLine({ name, onChange }: { name: CommitName; onChange: () => void }) {
  const t = useTranslations("atlasGit");
  const { identity, said } = name;
  if (said?.kind === "set") {
    return <FormSentence press={<SentencePress data-testid="git-name-undo" onClick={() => void name.undo(said.undo)}>{t("identity.undo")}</SentencePress>}>{t("identity.done")}</FormSentence>;
  }
  if (!identity) return null;
  const { source, sourceName } = identity;
  return (
    <div data-testid="git-commit-name" className="flex flex-col gap-1">
      <FormSentence ink="tertiary" press={<SentencePress data-testid="git-name-change" onClick={onChange}>{t("identity.change")}</SentencePress>}>
        {t("identity.line", { name: identity.name ?? "", email: identity.email ?? "" })}
      </FormSentence>
      {(source === "environment" || source === "worktree") && sourceName ? <FormSentence ink="tertiary">{t("identity.source", { source: sourceName })}</FormSentence> : null}
      {identity.setTwice ? <FormSentence ink="tertiary">{t("identity.setTwice")}</FormSentence> : null}
      {identity.mayBeUnsigned ? <FormSentence ink="tertiary">{t("identity.unsigned")}</FormSentence> : null}
    </div>
  );
}
