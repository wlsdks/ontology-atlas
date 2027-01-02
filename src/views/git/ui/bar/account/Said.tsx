import { useTranslations } from "use-intl";

import { FormSentence, SentencePress } from "@/features/commit-author";
import type { EarlierAccount, GitAccountsHere } from "@/features/git-accounts";
import { useFailureLookup } from "@/shared/lib/failures/use-failure-sentence";

const ONLY_BY_UNDO = { name: "earlierName", "sign-in": "earlierSignIn", "name-and-sign-in": "earlierBoth" } as const;

/** What the last press came to, with the way back. */
export function Said({ accounts }: { accounts: GitAccountsHere }) {
  const t = useTranslations("atlasGit.account");
  const lookup = useFailureLookup();
  const { now, said } = accounts;
  if (said === null) return null;
  const wordsFor = (act: "undo" | "undone", earlier: EarlierAccount) =>
    earlier === null ? t(act) : earlier.kind === "default" ? t(`${act}Default`) : t(`${act}To`, { label: earlier.label });
  if (said.kind === "failed" || said.kind === "unknown") {
    return (
      <div role="alert" data-testid="git-account-said">
        <FormSentence ink="warning">{(said.kind === "failed" ? lookup(said.code) : undefined) ?? t("unknown")}</FormSentence>
      </div>
    );
  }
  if (said.kind === "undone") {
    return (
      <div role="status" data-testid="git-account-said" className="flex flex-col gap-1">
        <FormSentence>{said.left.length === 0 ? wordsFor("undone", said.earlier) : t("undonePart", { settings: said.left.join(", ") })}</FormSentence>
        {said.staysListed === null ? null : <FormSentence>{t("stillListed", { label: said.staysListed })}</FormSentence>}
      </div>
    );
  }
  const undo = wordsFor("undo", said.earlier);
  const words = said.label === null ? t("doneDefault") : t(said.isByKey ? "doneKey" : "done", { label: said.label });
  return (
    <div role="status" data-testid="git-account-said" className="flex flex-col gap-1">
      <FormSentence ink="primary" press={<SentencePress data-testid="git-account-undo" disabled={accounts.isPressed} onClick={() => void accounts.putBack(said)}>{undo}</SentencePress>}>{words}</FormSentence>
      {said.earlierName === null ? null : <div data-testid="git-account-earlier-name"><FormSentence>{t("earlierKept", { label: said.earlierName })}</FormSentence></div>}
      {said.onlyByUndo === null ? null : <div data-testid="git-account-only-undo"><FormSentence>{t(ONLY_BY_UNDO[said.onlyByUndo], { undo })}</FormSentence></div>}
      {said.label !== null && now?.remoteHost === "github.com" ? <FormSentence>{t("cliOwn")}</FormSentence> : null}
      {said.label !== null && now?.hasSubmodules ? <FormSentence>{t("submodules")}</FormSentence> : null}
    </div>
  );
}
