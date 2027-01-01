import { useState, type ReactNode } from "react";
import { useTranslations } from "use-intl";

import { FormSentence, SentencePress } from "@/features/commit-author";
import { mismatchKey, personKey, signInKey, type GitAccountsHere } from "@/features/git-accounts";
import { cn } from "@/shared/lib/cn";
import type { AccountSignIn, ComesTo } from "@/shared/lib/git/accounts";
import type { GitIdentity } from "@/shared/lib/git/repository/identity";
import { isImeComposing } from "@/shared/lib/keyboard/ime-composition";
import { Button } from "@/shared/ui";
import { Input } from "@/shared/ui/fields/input";

const QUIET = "text-[color:var(--color-text-secondary)]";

function Dot({ isOn }: { isOn: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden className="shrink-0">
      <circle cx="8" cy="8" r="6.25" fill="none" stroke={isOn ? "var(--color-indigo-accent)" : "var(--color-text-tertiary)"} strokeWidth={isOn ? 2 : 1.5} />
      {isOn ? <circle cx="8" cy="8" r="2.75" fill="var(--color-indigo-accent)" /> : null}
    </svg>
  );
}

function Lines({ lines }: { lines: ComesTo["lines"] }) {
  const t = useTranslations("atlasGit.account");
  return (
    <ul data-testid="git-account-lines" className="flex flex-col gap-1 font-mono text-label [overflow-wrap:anywhere] text-[color:var(--color-text-secondary)]">
      {lines.map(({ key, value }) => (
        <li key={key}>{value === null ? t("lineOut", { key }) : `${key} = ${value}`}</li>
      ))}
    </ul>
  );
}

interface Row {
  id: string | null;
  label: string;
  person: string;
  by: AccountSignIn["kind"];
  isOn: boolean;
  comesTo: ComesTo;
  onChoose: (address: string | null) => void;
}

function AccountRow({ row, areLinesShown, isBusy, host, children }: { row: Row; areLinesShown: boolean; isBusy: boolean; host: string | null; children?: ReactNode }) {
  const t = useTranslations("atlasGit.account");
  const [address, setAddress] = useState<string | null>(null);
  const { isOn, comesTo } = row;
  const isAsked = address !== null && comesTo.needsAddress;
  const use = () => address?.trim() && row.onChoose(address);
  const notes = [
    ...(comesTo.address !== null ? [t("rowAddress", { to: comesTo.address })] : []),
    ...(comesTo.isSignInUnused ? [t("signInUnused")] : []),
  ];
  const hasMore = isAsked || notes.length > 0 || (areLinesShown && comesTo.lines.length > 0) || Boolean(children);
  return (
    <li role="none" className={cn("rounded-card", isOn && "bg-[color:var(--color-overlay-2)]")}>
      <button
        type="button"
        role="radio"
        aria-checked={isOn}
        aria-disabled={isBusy || undefined}
        data-testid={row.id === null ? "git-account-default" : "git-account-row"}
        onClick={() => {
          if (isBusy) return;
          if (comesTo.needsAddress) setAddress(address === null ? "" : null);
          else row.onChoose(null);
        }}
        className={cn(
          "flex min-h-13.5 w-full items-center gap-3 rounded-card px-2.5 py-1.5 text-left transition-colors duration-[var(--motion-fast)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)] focus-visible:ring-inset",
          !isOn && "hover:bg-[color:var(--color-overlay-1)]",
        )}
      >
        <Dot isOn={isOn} />
        <span className="min-w-0 flex-1">
          <span className="block font-[var(--font-weight-emphasis)] [overflow-wrap:anywhere] text-[color:var(--color-text-primary)]">{row.label}</span>
          <span className={cn("block [overflow-wrap:anywhere]", QUIET)}>{row.person}</span>
        </span>
        <span className={cn("shrink-0", QUIET)}>{t(signInKey(row.by))}</span>
      </button>
      {hasMore ? (
        <div className="flex flex-col gap-2 pr-2.5 pb-3 pl-9.5 empty:hidden">
          {notes.map((note) => <FormSentence key={note}>{note}</FormSentence>)}
          {isAsked ? (
            <div className="flex items-end gap-2">
              <Input
                leads
                label={t("addressOf", { host: host ?? "" })}
                data-testid="git-account-row-address"
                placeholder={`git@${host ?? "host"}:owner/repository.git`}
                autoComplete="off"
                spellCheck={false}
                autoFocus
                value={address}
                onChange={(event) => setAddress(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" || isImeComposing(event)) return;
                  event.preventDefault();
                  use();
                }}
                className="min-w-0 flex-1"
              />
              <Button size="sm" variant="outline" waiting={isBusy || address.trim() === ""} data-testid="git-account-row-use" onClick={use} className="shrink-0">{t("useHere")}</Button>
            </div>
          ) : null}
          {areLinesShown && comesTo.lines.length > 0 ? <Lines lines={comesTo.lines} /> : null}
          {children}
        </div>
      ) : null}
    </li>
  );
}

/** This computer's default, then every account of the list: one press has the repository use it. */
export function AccountList({ accounts, identity }: { accounts: GitAccountsHere; /** What the next commit would carry. */ identity: GitIdentity }) {
  const t = useTranslations("atlasGit.account");
  const [areLinesShown, setLinesShown] = useState(false);
  const { now, isPressed } = accounts;
  if (now === null) return null;
  const { chosen, defaultAccount } = now;
  const person = (name: string | null, email: string | null) => t("person", { name: name ?? "", email: email ?? "" });
  const rows: Row[] = [
    ...(defaultAccount === null ? [] : [{
      id: null,
      label: t("default"),
      person: person(defaultAccount.name, defaultAccount.email),
      by: "computer" as const,
      isOn: chosen.kind === "this-computers",
      comesTo: defaultAccount.comesTo,
      onChoose: () => void accounts.chooseDefault(),
    }]),
    ...now.accounts.map(({ account, comesTo }) => ({
      id: account.id,
      label: account.label,
      person: t(personKey(account), { name: account.name, email: account.email }),
      by: account.signsIn.kind,
      isOn: chosen.kind === "account" && chosen.id === account.id,
      comesTo,
      onChoose: (address: string | null) => void accounts.choose(account.id, account.label, account.signsIn.kind === "key", address),
    })),
  ];
  const astray = chosen.kind === "account" && !chosen.matches ? now.accounts.find(({ account }) => account.id === chosen.id)?.account : undefined;
  const toggle = now.accounts.length === 0 ? null : (
    <div><SentencePress data-testid="git-account-show-lines" aria-expanded={areLinesShown} onClick={() => setLinesShown(!areLinesShown)}>{t(areLinesShown ? "hideLines" : "showLines")}</SentencePress></div>
  );
  const isOnARow = rows.some((row) => row.isOn);
  return (
    // eslint-disable-next-line no-restricted-syntax -- choosing writes at once, so an arrow must not choose: Tab walks the rows and Enter or Space picks one
    <ul role="radiogroup" aria-label={t("title")} data-testid="git-account-list" className="-mx-2 flex min-h-0 shrink flex-col overflow-y-auto overscroll-contain">
      {chosen.kind === "own" ? (
        <li role="none" data-testid="git-account-own" className="rounded-card bg-[color:var(--color-overlay-2)]">
          <div className="flex min-h-13.5 items-center gap-3 px-2.5 py-1.5">
            <Dot isOn />
            <span className="min-w-0 flex-1">
              <span className="block font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t("own")}</span>
              <span className={cn("block [overflow-wrap:anywhere]", QUIET)}>{person(identity.name, identity.email)}</span>
            </span>
          </div>
        </li>
      ) : null}
      {rows.map((row) => (
        <AccountRow key={row.id ?? "default"} row={row} areLinesShown={areLinesShown} isBusy={isPressed} host={now.remoteHost}>
          {row.isOn ? (
            <>
              {astray ? (
                <div data-testid="git-account-mismatch">
                  <FormSentence ink="warning" press={<SentencePress data-testid="git-account-use-again" onClick={() => row.onChoose(null)}>{t("useAgain", { label: row.label })}</SentencePress>}>
                    {t(mismatchKey(astray, identity), { label: row.label, name: identity.name ?? "", email: identity.email ?? "" })}
                  </FormSentence>
                </div>
              ) : null}
              {toggle}
            </>
          ) : null}
        </AccountRow>
      ))}
      {isOnARow || toggle === null ? null : <li role="none" className="px-2.5 pt-2">{toggle}</li>}
    </ul>
  );
}
