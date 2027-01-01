import { useTranslations } from "use-intl";

import { FormSentence, SentencePress } from "@/features/commit-author";
import { mismatchKey, type AccountMismatch } from "@/features/git-accounts";
import { useFailureLookup } from "@/shared/lib/failures/use-failure-sentence";
import type { GitIdentity } from "@/shared/lib/git/repository/identity";
import { requestGitAccountsOpen } from "@/shared/lib/keyboard/surface-requests";

/** In place of whose name the next commit carries: it is not the account the person chose here. */
export function AccountMismatchLine({ mismatch, identity }: { mismatch: AccountMismatch; identity: GitIdentity | null }) {
  const t = useTranslations("atlasGit.account");
  const lookup = useFailureLookup();
  const { account, said } = mismatch;
  const { label } = account;
  if (identity === null) return null;
  return (
    <div data-testid="git-commit-account-mismatch" className="flex flex-col gap-1">
      <FormSentence
        ink="warning"
        press={
          <span className="whitespace-nowrap">
            <span className="mr-3"><SentencePress data-testid="git-commit-account-again" disabled={mismatch.isPressed} onClick={mismatch.useAgain}>{t("useAgain", { label })}</SentencePress></span>{" "}
            <SentencePress data-testid="git-commit-account-change" onClick={requestGitAccountsOpen}>{t("change")}</SentencePress>
          </span>
        }
      >
        {t(mismatchKey(account, identity), { label, name: identity.name ?? "", email: identity.email ?? "" })}
      </FormSentence>
      {said?.kind === "failed" || said?.kind === "unknown" ? (
        <div role="alert"><FormSentence ink="warning">{(said.kind === "failed" ? lookup(said.code) : undefined) ?? t("unknown")}</FormSentence></div>
      ) : null}
    </div>
  );
}
