import { useEffect, useRef } from "react";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { controlClass } from "@/shared/ui";
import { fieldClass } from "@/shared/ui/control-class";
import { PAGE_HEADER_FRAMES } from "@/shared/ui/layout/page-header-bar";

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
}: {
  url: string;
  setUrl: (url: string) => void;
  running: boolean;
  error: string | null;
  onSubmit: () => void;
  onClose: () => void;
}) {
  const t = useTranslations("atlasGit");
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus({ preventScroll: true }), []);
  return (
    <form
      id="git-connect-remote"
      data-testid="git-connect-remote"
      onSubmit={(event) => {
        event.preventDefault();
        if (!running && url.trim() !== "") onSubmit();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || running) return;
        event.preventDefault();
        onClose();
      }}
      className={cn("git-fade-in shrink-0 border-b border-[color:var(--color-divider)] py-3", PAGE_HEADER_FRAMES.page)}
    >
      <div className="flex flex-col gap-2 rounded-[var(--radius-card)] border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)] p-3">
        <p className="text-label leading-prose text-[color:var(--color-text-tertiary)]">{t("remoteSetupBody")}</p>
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
            disabled={running || url.trim() === ""}
            className={controlClass({ tone: "onAccent", className: "hover:bg-[color:var(--color-indigo-brand-hover)]" })}
          >
            {running ? t("remoteRunning") : t("remoteSubmit")}
          </button>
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
