import { useEffect, useRef } from "react";
import { fieldClass } from "@/shared/ui/control-class";
import { controlClass } from "@/shared/ui";
import { cn } from "@/shared/lib/cn";
import type { Translator } from "../lib/translator";

/**
 * A one-line result for a remote action, in the legend row under the track, so a result moves
 * neither the buttons under the pointer nor the timeline below.
 */
export function RemoteResultLine({
  notice,
  error,
  kind = "remote",
}: {
  notice: string | null;
  error: string | null;
  kind?: "remote" | "restore";
}) {
  const ref = useRef<HTMLParagraphElement | null>(null);
  const text = error ?? notice;
  /*
   * When the pressed button leaves with its result (a first send), the result takes focus
   * instead of `<body>`; a button still present keeps it.
   */
  useEffect(() => {
    if (!text || typeof document === "undefined") return;
    const active = document.activeElement;
    if (!active || active === document.body) ref.current?.focus({ preventScroll: true });
  }, [text]);
  if (!text) return null;
  return (
    <p
      ref={ref}
      tabIndex={-1}
      role="status"
      title={text}
      data-testid={error ? `atlas-git-${kind}-error` : `atlas-git-${kind}-notice`}
      className={cn(
        "git-fade-in max-w-full min-w-0 text-label leading-label focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]",
        // An error ends with what to fix, so it wraps; a notice stays one line.
        error
          ? "wrap-anywhere text-pretty text-[color:var(--color-danger-text)]"
          : "truncate text-[color:var(--color-text-tertiary)]",
      )}
    >
      {text}
    </p>
  );
}

/**
 * Registering a remote, opened from the remote plate's door; optional, not a connect step. Only the
 * typed address is used, never a guess (trust charter), and saving it sends nothing.
 */
export function RemoteSetup({
  t,
  remoteUrl,
  setRemoteUrl,
  remoteRunning,
  remoteError,
  remoteNotice,
  onSubmit,
}: {
  t: Translator;
  remoteUrl: string;
  setRemoteUrl: (v: string) => void;
  remoteRunning: boolean;
  remoteError: string | null;
  remoteNotice: string | null;
  onSubmit: () => void;
}) {
  return (
    <div
      data-testid="atlas-git-remote-setup"
      className="git-fade-in flex shrink-0 flex-col gap-2 rounded-[var(--radius-card)] border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)] p-3"
    >
      <p className="text-label leading-prose text-[color:var(--color-text-tertiary)]">
        {t("remoteSetupBody")}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={remoteUrl}
          aria-label={t("remoteFieldLabel")}
          placeholder={t("remoteFieldPlaceholder")}
          data-testid="atlas-git-remote-input"
          onChange={(event) => setRemoteUrl(event.target.value)}
          className={fieldClass({ size: "md", className: "min-w-[220px] flex-1 font-mono" })}
        />
        <button
          type="button"
          data-testid="atlas-git-remote-submit"
          disabled={remoteRunning || remoteUrl.trim() === ""}
          onClick={onSubmit}
          className={controlClass({
            tone: "onAccent",
            className: "hover:bg-[color:var(--color-indigo-brand-hover)]",
          })}
        >
          {remoteRunning ? t("remoteRunning") : t("remoteSubmit")}
        </button>
      </div>
      {remoteError ? (
        <div className="git-fade-in flex flex-col gap-0.5" data-testid="atlas-git-remote-error">
          <p className="text-label text-[color:var(--color-danger-text)]">{remoteError}</p>
          {/* Say every time that the data is safe even on failure. */}
          <p className="text-caption text-[color:var(--color-text-quaternary)]">
            {t("remoteFailedSafe")}
          </p>
        </div>
      ) : null}
      {remoteNotice ? (
        <p
          className="git-fade-in text-label text-[color:var(--color-text-secondary)]"
          data-testid="atlas-git-remote-notice"
        >
          {remoteNotice}
        </p>
      ) : null}
      <p className="text-caption text-[color:var(--color-text-quaternary)]">{t("remoteHelp")}</p>
    </div>
  );
}
