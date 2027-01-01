import { useEffect, useRef } from "react";
import { useTranslations } from "use-intl";

import { Button, controlClass } from "@/shared/ui";
import { fieldClass } from "@/shared/ui/control-class";

import { typeableAddress, type OriginAddress } from "../../model/origin-address";

function wordsOf(changes: OriginAddress | null) {
  if (changes === null) return "remoteSetupBody";
  if (changes.hidesSignIn) return typeableAddress(changes) === "" ? "remoteChangeUnread" : "remoteChangeHidden";
  return changes.isOfBranch ? "remoteChangeBody" : "remoteChangeAside";
}

/**
 * Registering a remote, opened from the bar; optional, not a connect step. Only the typed address is
 * used, never a guess (trust charter), and saving it sends nothing.
 */
export function ConnectRemote({
  url,
  setUrl,
  running,
  error,
  onSubmit,
  onClose,
  changes = null,
}: {
  url: string;
  setUrl: (url: string) => void;
  running: boolean;
  error: string | null;
  onSubmit: () => void;
  onClose: () => void;
  /** The address there is, where another one is to take its place. */
  changes?: OriginAddress | null;
}) {
  const t = useTranslations("atlasGit");
  /** Saving the shown address as it stands would only take out what signs in. */
  const isIdle = running || url.trim() === "" || url.trim() === changes?.address;
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus({ preventScroll: true }), []);
  return (
    <form
      id="git-connect-remote"
      data-testid="git-connect-remote"
      onSubmit={(event) => {
        event.preventDefault();
        if (!isIdle) onSubmit();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || running) return;
        event.preventDefault();
        onClose();
      }}
      className="git-fade-in shrink-0 px-5 pt-1 pb-3"
    >
      <div className="flex flex-col gap-2 rounded-[var(--radius-card)] border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)] p-3">
        <p className="text-label leading-prose text-[color:var(--color-text-tertiary)]">{t(wordsOf(changes))}</p>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={field}
            type="text"
            value={url}
            aria-label={t("remoteFieldLabel")}
            placeholder={t("remoteFieldPlaceholder")}
            data-testid="git-connect-address"
            onChange={(event) => setUrl(event.target.value)}
            className={fieldClass({ size: "md", className: "min-w-[220px] flex-1 font-mono" })}
          />
          <button
            type="submit"
            data-testid="git-connect-submit"
            disabled={isIdle}
            className={controlClass({ tone: "onAccent", className: "hover:bg-[color:var(--color-indigo-brand-hover)]" })}
          >
            {running ? t("remoteRunning") : t(changes === null ? "remoteSubmit" : "remoteChangeSubmit")}
          </button>
          {changes === null ? null : <Button variant="ghost" size="md" data-testid="git-connect-cancel" disabled={running} onClick={onClose}>{t("act.cancel")}</Button>}
        </div>
        {error ? (
          <div role="status" className="git-fade-in flex flex-col gap-0.5" data-testid="git-connect-error">
            <p className="text-label text-[color:var(--color-danger-text)]">{error}</p>
            {/* Say every time that the data is safe even on failure. */}
            <p className="text-caption text-[color:var(--color-text-quaternary)]">{t("remoteFailedSafe")}</p>
          </div>
        ) : null}
        <p className="text-caption text-[color:var(--color-text-quaternary)]">{t("remoteHelp")}</p>
      </div>
    </form>
  );
}
