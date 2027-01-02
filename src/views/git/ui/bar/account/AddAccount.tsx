import { ChevronLeft } from "lucide-react";
import { useTranslations } from "use-intl";

import { FormSentence } from "@/features/commit-author";
import { AccountFields, typedOf, wordsOf, type AccountDraft, type GitAccountsHere } from "@/features/git-accounts";
import type { GitAccountsNow } from "@/shared/lib/git/accounts";
import { useLatestRef } from "@/shared/lib/use-latest-ref";
import { Button, IconButton } from "@/shared/ui";

import { Said } from "./Said";

/** A new account, saved and used here by one press. What the press does stands beside it and never scrolls away. */
export function AddAccount({ accounts, now, name, remoteAddress, draft, onWrite, onClose }: {
  accounts: GitAccountsHere;
  now: GitAccountsNow;
  /** The name Git already uses here. */
  name: string | null;
  remoteAddress: string | null;
  draft: AccountDraft;
  onWrite: (draft: AccountDraft | null) => void;
  onClose: () => void;
}) {
  const t = useTranslations("atlasGit.account");
  const latest = useLatestRef(draft);
  const filled = { name, host: now.remoteHost };
  const words = wordsOf(draft, filled);
  const asksAddress = draft.by === "key" && now.needsKeyAddress;
  const typed = typedOf(draft, filled);
  const isReady = typed !== null && !(asksAddress && draft.address.trim() === "");
  const press = () => {
    if (!isReady || accounts.isPressed) return;
    void accounts
      .saveAndChoose(typed, asksAddress ? draft.address : null, (id) => onWrite({ ...latest.current, id }))
      .then((isDone) => {
        if (!isDone) return;
        onWrite(null);
        onClose();
      });
  };
  const label = words.label === "" ? t("thisLabel") : words.label;
  const email = words.email === "" ? t("thisEmail") : words.email;
  const effect = now.signInKept !== null ? "effectNoSignIn" : draft.by === "key" ? "effectKey" : draft.by === "saved" ? "effect" : "effectNameOnly";
  const to = draft.by === "key" ? (now.keyAddress ?? (asksAddress ? draft.address.trim() : "")) : (now.earlierAddress ?? "");
  return (
    <>
      <h2 className="-ml-1.5 flex shrink-0 items-center gap-1.5 text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
        <IconButton size="sm" label={t("back")} data-testid="git-account-back" onClick={onClose}><ChevronLeft size={16} aria-hidden /></IconButton>
        {t("add")}
      </h2>
      <div className="-mx-4 mt-2.5 min-h-0 shrink overflow-y-auto overscroll-contain px-4 pb-0.5">
        <AccountFields draft={draft} filled={filled} asksAddress={asksAddress} onWrite={onWrite} onEnter={press} />
      </div>
      <div className="mt-3.5 flex shrink-0 flex-col gap-2 border-t border-[color:var(--color-divider)] pt-3">
        <div data-testid="git-account-effect" className="flex flex-col gap-1">
          <FormSentence ink="primary">{t(effect, { label, email })}</FormSentence>
          {now.signInKept === null ? null : <FormSentence>{t(now.signInKept === "in-address" ? "addressPassword" : "pushAddress")}</FormSentence>}
          {now.signInKept === null && to !== "" && remoteAddress !== null ? <FormSentence>{t("addressChanges", { from: remoteAddress, to })}</FormSentence> : null}
          {now.variable === null ? null : <div data-testid="git-account-form-variable"><FormSentence ink="warning">{t("variable", { name: now.variable })}</FormSentence></div>}
          {now.unpushed > 0 ? <FormSentence>{t("unpushed", { count: now.unpushed })}</FormSentence> : null}
        </div>
        {accounts.said?.kind === "failed" || accounts.said?.kind === "unknown" ? <Said accounts={accounts} /> : null}
        <div className="mt-0.5 flex items-center gap-2">
          <Button size="sm" variant="primary" waiting={!isReady || accounts.isPressed} data-testid="git-account-save-here" onClick={press}>{t("saveHere")}</Button>
          <Button
            size="sm"
            variant="outline"
            data-testid="git-account-cancel"
            onClick={() => {
              onWrite(null);
              onClose();
            }}
          >
            {t("cancel")}
          </Button>
        </div>
      </div>
    </>
  );
}
