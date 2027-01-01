import { useEffect, useEffectEvent, type ComponentType } from "react";
import { CircleUser } from "lucide-react";
import { useTranslations } from "use-intl";

import { AuthorUse, CommitNameFields, CommitNameLine, isAuthorUnfamiliar, useCommitName } from "@/features/commit-author";
import { cn } from "@/shared/lib/cn";
import { useFocusIntent } from "@/shared/lib/focus-intent/use-focus-intent";
import { useDismissibleMenu } from "@/shared/lib/overlays/use-dismissible-menu";
import { Button } from "@/shared/ui";
import { menuSurface } from "@/shared/ui/surfaces/menu-surface";

import type { OriginAddress } from "../../model/origin-address";
import { BarPress } from "./BarPress";

const QUIET = "text-[color:var(--color-text-tertiary)]";
const Unfamiliar: ComponentType<{ size?: number }> = ({ size }) => <CircleUser size={size} className="text-[color:var(--color-status-warning)]" />;

/** Whose name the commits made here carry and where they are sent, at the end of the bar, and the way to change both for this repository. */
export function Account({ vaultPath, head, remote, onChangeRemote, asksName }: { vaultPath: string; head: string | null | undefined; /** Where `origin` is; `null` where a press could not change it. */ remote: Pick<OriginAddress, "address" | "hidesSignIn"> | null; onChangeRemote: () => void; /** The person came for the form (`GIT_NAME_ADDRESS`): it stands open while no name is set. */ asksName: boolean }) {
  const t = useTranslations("atlasGit.account");
  const name = useCommitName(vaultPath, head);
  const { open, setOpen, ref } = useDismissibleMenu({ closeOnFocusAway: true });
  const intent = useFocusIntent();
  const { identity, isMissing, isChanging, said } = name;
  // Before the first commit no email is on any.
  const isUnfamiliar = head !== null && isAuthorUnfamiliar(identity);
  const hasFields = isMissing || isChanging;
  const inPanel = (selector: string) => intent.focus(() => ref.current?.querySelector<HTMLElement>(selector) ?? null);
  const backToChange = () => inPanel('[data-testid="git-account-change"], [data-testid="git-name-undo"]');
  const openForm = useEffectEvent(() => {
    setOpen(true);
    inPanel('[data-testid="git-name-name"]');
  });
  useEffect(() => {
    if (asksName && isMissing) openForm();
  }, [asksName, isMissing]);
  if (identity === null) return null;
  return (
    <div ref={ref} data-testid="git-account" className="relative ml-3 flex shrink-0 items-center @max-[76rem]/git:ml-1">
      <BarPress
        aria-expanded={open}
        aria-controls={open ? "git-account-panel" : undefined}
        data-testid="git-account-press"
        icon={isUnfamiliar ? Unfamiliar : CircleUser}
        label={identity.name ?? t("press")}
        hint={identity.name === null ? t("title") : t("hint", { name: identity.name })}
        spoken={isUnfamiliar ? t("unfamiliar") : null}
        isOpen={open}
        onClick={() => setOpen(!open)}
        className="w-21 px-2"
      />
      {open ? (
        <section id="git-account-panel" aria-label={t("title")} data-testid="git-account-panel" className={cn(menuSurface("app"), "absolute top-full right-0 z-10 mt-3.5 w-[min(420px,calc(100vw-6rem))] px-4 pt-3.5 pb-4 text-left whitespace-normal")}>
          <h2 className="text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t("title")}</h2>
          <div className="mt-3 border-t border-[color:var(--color-divider)] pt-3 text-body">
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1 text-pretty break-keep">
                <h3 className={cn("text-label", QUIET)}>{t("author")}</h3>
                {isMissing ? null : (
                  <p data-testid="git-account-author" className="mt-0.5 [overflow-wrap:anywhere] text-[color:var(--color-text-secondary)]">
                    <span className="font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{identity.name}</span> {identity.email}
                  </p>
                )}
                {hasFields ? null : <p className={cn("mt-0.5", QUIET)}><AuthorUse identity={identity} /></p>}
              </div>
              {hasFields ? null : (
                <Button
                  size="sm"
                  variant="outline"
                  data-testid="git-account-change"
                  onClick={() => {
                    name.change();
                    inPanel('[data-testid="git-name-name"]');
                  }}
                  className="shrink-0"
                >
                  {t("change")}
                </Button>
              )}
            </div>
            {hasFields ? (
              <div className="mt-2.5">
                <CommitNameFields
                  name={name}
                  onCancel={() => {
                    name.cancel();
                    backToChange();
                  }}
                  onSet={backToChange}
                />
              </div>
            ) : null}
            {isUnfamiliar && !hasFields ? <p data-testid="git-account-unfamiliar" className="mt-2 text-[color:var(--color-status-warning)]">{t("unfamiliar")}</p> : null}
            {!hasFields && said?.kind === "set" ? <div className="mt-2"><CommitNameLine name={name} onChange={name.change} /></div> : null}
          </div>
          {remote === null ? null : (
            <div className="mt-3 flex items-start gap-3 border-t border-[color:var(--color-divider)] pt-3 text-body">
              <div className="min-w-0 flex-1 text-pretty break-keep">
                <h3 className={cn("text-label", QUIET)}>{t("remote")}</h3>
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
        </section>
      ) : null}
    </div>
  );
}
