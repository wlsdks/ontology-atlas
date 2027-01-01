import { useEffect, useEffectEvent, useState, type ComponentType } from "react";
import { CircleUser, Plus } from "lucide-react";
import { useTranslations } from "use-intl";

import { FormSentence, isAuthorUnfamiliar, SentencePress, useCommitName } from "@/features/commit-author";
import { isDraftTouched, mismatchKey, NEW_DRAFT, useGitAccountsHere, type AccountDraft } from "@/features/git-accounts";
import { cn } from "@/shared/lib/cn";
import { useFailureLookup } from "@/shared/lib/failures/use-failure-sentence";
import { useFocusIntent } from "@/shared/lib/focus-intent/use-focus-intent";
import { OPEN_GIT_ACCOUNTS_EVENT, requestSettingsOpen, useSurfaceRequest } from "@/shared/lib/keyboard/surface-requests";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";
import { useDismissibleMenu } from "@/shared/lib/overlays/use-dismissible-menu";
import { Button } from "@/shared/ui";
import { FadingScroller } from "@/shared/ui/layout/fading-scroller";
import { menuSurface } from "@/shared/ui/surfaces/menu-surface";

import type { OriginAddress } from "../../model/origin-address";
import { AccountList } from "./account/AccountList";
import { AddAccount } from "./account/AddAccount";
import { Said } from "./account/Said";
import { BarPress } from "./BarPress";

const QUIET = "text-[color:var(--color-text-tertiary)]";
const Warned: ComponentType<{ size?: number }> = ({ size }) => <CircleUser size={size} className="text-[color:var(--color-status-warning)]" />;

interface AccountProps {
  vaultPath: string;
  head: string | null | undefined;
  /** Where `origin` is; `null` where a press could not change it. */
  remote: Pick<OriginAddress, "address" | "hidesSignIn"> | null;
  onChangeRemote: () => void;
  /** The repository's own settings changed, and `origin` may have too. */
  onSettingsWritten: () => void;
  /** The person came for the form (`GIT_NAME_ADDRESS`): it stands open while no name is set. */
  asksName: boolean;
}

/** Which account the commits made here carry and who signs in to the remote, at the end of the bar, and the way to choose another for this repository. */
export function Account({ vaultPath, head, remote, onChangeRemote, onSettingsWritten, asksName }: AccountProps) {
  const t = useTranslations("atlasGit.account");
  const lookup = useFailureLookup();
  const { identity, isMissing } = useCommitName(vaultPath, head);
  const accounts = useGitAccountsHere(vaultPath, `${head} ${remote?.address}`, onSettingsWritten);
  const [draft, setDraft] = useArrivalMemory<AccountDraft | null>(`${vaultPath}:git-account-draft`, null, isDraftTouched);
  /** `null`: the form stands where there is nothing to choose from, or a typed account waits. */
  const [form, setForm] = useState<"open" | "closed" | null>(null);
  const { open, setOpen, ref } = useDismissibleMenu({ closeOnFocusAway: true });
  const intent = useFocusIntent();
  const { now, said, forgetRead } = accounts;
  useEffect(() => (open ? forgetRead : undefined), [open, forgetRead]);
  /** It comes under the whole list, which may be longer than the panel. */
  const showSaid = useEffectEvent(() => ref.current?.querySelector('[data-testid="git-account-said"]')?.scrollIntoView({ block: "nearest" }));
  useEffect(() => {
    if (said !== null) showSaid();
  }, [said]);
  const inPanel = (selector: string) => intent.focus(() => ref.current?.querySelector<HTMLElement>(selector) ?? null);
  const openForm = () => {
    accounts.forgetSaid();
    setForm("open");
    inPanel('[data-testid="git-account-email"]');
  };
  const arrive = useEffectEvent(() => {
    setOpen(true);
    inPanel('[data-testid="git-account-email"]');
  });
  useSurfaceRequest(OPEN_GIT_ACCOUNTS_EVENT, () => {
    setForm(null);
    setOpen(true);
    inPanel('[role="radio"][aria-checked="true"]');
    return true;
  });
  const isAskedForName = asksName && isMissing && now !== null;
  useEffect(() => {
    if (isAskedForName) arrive();
  }, [isAskedForName]);
  if (identity === null) return null;

  const chosen = now?.chosen ?? null;
  const account = chosen?.kind === "account" ? (now?.accounts.find((each) => each.account.id === chosen.id)?.account ?? null) : null;
  const isMismatch = chosen?.kind === "account" && !chosen.matches;
  // Before the first commit no email is on any. An account was chosen with its email in sight.
  const isUnfamiliar = head !== null && account === null && isAuthorUnfamiliar(identity);
  const label = isMismatch ? t("wrongAccount") : account !== null ? account.label : identity.name;
  const hasAccounts = now !== null && now.accounts.length > 0;
  const isAdding = form === null ? isDraftTouched(draft) || (isMissing && !hasAccounts) : form === "open";
  const warning = isMismatch && account !== null ? t(mismatchKey(account, identity), { label: account.label, name: identity.name ?? "", email: identity.email ?? "" }) : isUnfamiliar ? t("unfamiliar") : null;
  return (
    <div ref={ref} data-testid="git-account" className="relative ml-3 flex shrink-0 items-center @max-[76rem]/git:ml-1">
      <BarPress
        aria-expanded={open}
        aria-controls={open ? "git-account-panel" : undefined}
        data-testid="git-account-press"
        icon={warning === null ? CircleUser : Warned}
        label={label ?? t("press")}
        hint={identity.name === null ? t("title") : t("hint", { name: `${identity.name} · ${identity.email ?? ""}` })}
        spoken={warning}
        isOpen={open}
        isFault={isMismatch}
        onClick={() => {
          if (!open) setForm(null);
          setOpen(!open);
        }}
        className={cn("w-24", isMismatch ? "px-0.5" : "px-2")}
      />
      {open ? (
        <section
          id="git-account-panel"
          aria-label={t(isAdding ? "add" : "title")}
          data-testid="git-account-panel"
          className={cn(menuSurface("app"), "absolute top-full right-0 z-10 mt-3.5 flex max-h-[calc(100dvh-10rem)] w-[min(420px,calc(100vw-6rem))] flex-col text-left text-body whitespace-normal")}
        >
          <FadingScroller testId="git-account-scroller" label={t(isAdding ? "add" : "title")} className="flex flex-col px-4 pt-3.5 pb-4">
            {isAdding && now !== null ? (
              <AddAccount
                accounts={accounts}
                now={now}
                name={isMismatch ? (now?.defaultAccount?.name ?? null) : identity.name}
                remoteAddress={remote?.address ?? null}
                draft={draft ?? NEW_DRAFT}
                onWrite={setDraft}
                onClose={() => {
                  setForm("closed");
                  inPanel('[data-testid="git-account-undo"], [data-testid="git-account-add"]');
                }}
              />
            ) : (
              <>
                <h2 className="shrink-0 text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t("title")}</h2>
                <div className="mt-1 flex shrink-0 flex-col gap-1 pb-2.5">
                  {now === null ? (
                    accounts.failure === null ? null : <FormSentence ink="warning">{lookup(accounts.failure) ?? t("listFailed")}</FormSentence>
                  ) : (
                    <>
                      <FormSentence>{isMissing ? t("nameMissing") : !hasAccounts ? t("effectListAlone") : t(now.signInKept === null ? "effectList" : "effectListNameOnly")}</FormSentence>
                      {hasAccounts && now.signInKept !== null ? <FormSentence>{t(now.signInKept === "in-address" ? "addressPassword" : "pushAddress")}</FormSentence> : null}
                      {hasAccounts && now.unpushed > 0 ? <FormSentence>{t("unpushed", { count: now.unpushed })}</FormSentence> : null}
                    </>
                  )}
                  {isUnfamiliar ? <div data-testid="git-account-unfamiliar"><FormSentence ink="warning">{t("unfamiliar")}</FormSentence></div> : null}
                  {identity.mayBeUnsigned ? <FormSentence>{t("unsigned")}</FormSentence> : null}
                  {now?.variable ? <FormSentence ink="warning">{t("variable", { name: now.variable })}</FormSentence> : null}
                  {now?.unusableKey ? <div data-testid="git-account-key-unusable"><FormSentence ink="warning">{t(now.unusableKey.file === "gone" ? "keyGoneHere" : "keyOpenHere", { path: now.unusableKey.path })}</FormSentence></div> : null}
                  {now?.leftUserName ? <div data-testid="git-account-left-user"><FormSentence ink="warning">{now.leftUserName.host === null ? t("leftUser") : t("leftUserAt", { host: now.leftUserName.host })}</FormSentence></div> : null}
                  {now?.program && !now.unusableKey ? (
                    <div data-testid="git-account-program">
                      <FormSentence ink="warning" press={now.program.key === null ? null : <SentencePress data-testid="git-account-use-key" onClick={() => void accounts.acceptKey(now.program!.key!)}>{t("useKey")}</SentencePress>}>
                        {now.program.key === null ? t("program") : t("programKey", { path: now.program.key })}
                      </FormSentence>
                    </div>
                  ) : null}
                </div>
                <AccountList accounts={accounts} identity={identity} />
                {accounts.said === null || (isMismatch && accounts.said.kind === "chosen") ? null : <div className="mt-3 shrink-0"><Said accounts={accounts} /></div>}
                {now === null ? null : (
                  <div className="mt-2.5 flex shrink-0 items-center gap-3">
                    <Button size="sm" variant="outline" data-testid="git-account-add" onClick={openForm}>
                      <Plus size={14} aria-hidden />
                      {t("add")}
                    </Button>
                    {hasAccounts ? (
                      <span className="ml-auto">
                        <SentencePress
                          data-testid="git-account-manage"
                          onClick={() => {
                            setOpen(false);
                            requestSettingsOpen({ settingId: "git-accounts" });
                          }}
                        >
                          {t("manage")}
                        </SentencePress>
                      </span>
                    ) : null}
                  </div>
                )}
                {remote === null ? null : (
                  <div className="mt-3.5 flex shrink-0 items-center gap-3 border-t border-[color:var(--color-divider)] pt-3">
                    <div className="min-w-0 flex-1 text-pretty break-keep">
                      <h3 className="text-[color:var(--color-text-secondary)]">{t("remote")}</h3>
                      {remote.address === null ? null : <p data-testid="git-account-remote" className="mt-0.5 font-mono text-label [overflow-wrap:anywhere] text-[color:var(--color-text-secondary)]">{remote.address}</p>}
                      {remote.hidesSignIn ? <p className={cn("mt-0.5", QUIET)}>{t(remote.address === null ? "remoteUnread" : "remoteHidden")}</p> : null}
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      data-testid="git-account-remote-change"
                      aria-label={t("remoteChange")}
                      onClick={() => {
                        setOpen(false);
                        onChangeRemote();
                      }}
                      className="shrink-0"
                    >
                      {t("change")}
                    </Button>
                  </div>
                )}
              </>
            )}
          </FadingScroller>
        </section>
      ) : null}
    </div>
  );
}
