import { useTranslations } from "use-intl";

import type { GitIdentity } from "@/shared/lib/git/repository/identity";

import type { CommitName } from "../../model/use-commit-name";
import { FormSentence, SentencePress } from "./FormSentence";

/** What else a person may want to know of that name, the weightiest first. */
export function nameNotes(identity: GitIdentity | null, t: ReturnType<typeof useTranslations<"atlasGit">>): string[] {
  if (!identity) return [];
  const { mayBeUnsigned, setTwice, source, sourceName } = identity;
  return [
    ...(mayBeUnsigned ? [t("identity.unsigned")] : []),
    ...(setTwice ? [t("identity.setTwice")] : []),
    ...((source === "environment" || source === "worktree") && sourceName ? [t("identity.source", { source: sourceName })] : []),
  ];
}

/** Whose name the next commit carries, said before the press where it may be the wrong one. */
export function CommitNameLine({ name, onChange }: { name: CommitName; onChange: () => void }) {
  const t = useTranslations("atlasGit");
  const { identity, said } = name;
  if (said?.kind === "set") {
    return <FormSentence press={<SentencePress data-testid="git-name-undo" onClick={() => void name.undo(said.undo)}>{t("identity.undo")}</SentencePress>}>{t("identity.done")}</FormSentence>;
  }
  if (!identity) return null;
  const [note] = nameNotes(identity, t);
  return (
    <div data-testid="git-commit-name" className="flex flex-col gap-1">
      <FormSentence ink="tertiary" press={<SentencePress data-testid="git-name-change" onClick={onChange}>{t("identity.change")}</SentencePress>}>
        {t("identity.line", { name: identity.name ?? "", email: identity.email ?? "" })}
      </FormSentence>
      {note ? <FormSentence ink="tertiary">{note}</FormSentence> : null}
    </div>
  );
}
