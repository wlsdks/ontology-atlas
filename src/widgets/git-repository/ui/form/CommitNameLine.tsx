import { useTranslations } from "use-intl";

import { gitErrorMessage } from "@/shared/lib/git/tauri-git";
import type { GitIdentity } from "@/shared/lib/git/repository/identity";
import { useFailureLookup } from "@/shared/lib/failures/use-failure-sentence";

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
  const lookup = useFailureLookup();
  const { identity, said } = name;
  const [note] = nameNotes(identity, t);
  const line = identity ? (
    <div data-testid="git-commit-name" className="flex flex-col gap-1">
      <FormSentence ink="tertiary" press={<SentencePress data-testid="git-name-change" onClick={onChange}>{t("identity.change")}</SentencePress>}>
        {t("identity.line", { name: identity.name ?? "", email: identity.email ?? "" })}
      </FormSentence>
      {note ? <FormSentence ink="tertiary">{note}</FormSentence> : null}
    </div>
  ) : null;
  if (said?.kind !== "set") return line;
  const hasFailed = said.notUndone !== undefined;
  return (
    <div className="flex flex-col gap-2">
      <div role={hasFailed ? "alert" : undefined}>
        <FormSentence
          ink={hasFailed ? "warning" : "secondary"}
          press={<SentencePress data-testid="git-name-undo" onClick={() => void name.undo(said.undo)}>{t("identity.undo")}</SentencePress>}
        >
          {hasFailed ? gitErrorMessage(said.notUndone, lookup) : t("identity.done")}
        </FormSentence>
      </div>
      {/* The reason may send the person to Change, which stands with the name. */}
      {hasFailed ? line : null}
    </div>
  );
}
