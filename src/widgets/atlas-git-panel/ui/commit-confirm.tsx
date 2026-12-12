import { useEffect, useRef, type KeyboardEvent, type MutableRefObject } from "react";
import { cn } from "@/shared/lib/cn";
import { isImeComposing } from "@/shared/lib/keyboard/ime-composition";
import { ShieldCheck } from "lucide-react";
import type { GitSnapshotResult } from "@/shared/lib/git/tauri-git";
import { Button, Checkbox } from "@/shared/ui";
import { fieldClass } from "@/shared/ui/control-class";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import type { GitRemoteState } from "../lib/remote-state";
import type { Translator } from "../lib/translator";
import { CONFIRM_PLACEMENT } from "./DocumentConfirmStep";

/**
 * The commit confirm, opened inside the not-committed stretch right after the documents it
 * records: the exact title, an opt-in send (off unless Push opened it), and what is recorded.
 */
export function CommitComposer({
  t,
  changeCount,
  predictedSubject,
  snapshotMessage,
  setSnapshotMessage,
  pushOptIn,
  setPushOptIn,
  upstream,
  remoteState,
  branch,
  snapshotting,
  initialRef,
  onKeyDown,
  onCancel,
  onConfirm,
}: {
  t: Translator;
  changeCount: number;
  predictedSubject: string;
  snapshotMessage: string;
  setSnapshotMessage: (value: string) => void;
  pushOptIn: boolean;
  setPushOptIn: (value: boolean) => void;
  upstream: string | null;
  remoteState: GitRemoteState;
  branch: string | null;
  snapshotting: boolean;
  initialRef: MutableRefObject<HTMLElement | null>;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div
      role="group"
      aria-label={t("messageLabel")}
      onKeyDown={onKeyDown}
      data-testid="atlas-git-confirm-step"
      className="git-fade-in mt-1.5 mr-3.5 mb-2.5 ml-[30px] flex flex-col gap-2 rounded-[var(--radius-card)] border border-[color:var(--color-border-strong)] bg-[color:var(--color-panel)] p-3"
    >
      <p className="text-label leading-label text-[color:var(--color-text-tertiary)]">{t("confirmBody")}</p>
      <textarea
        ref={(node) => {
          initialRef.current = node;
        }}
        rows={3}
        data-testid="atlas-git-message-input"
        value={snapshotMessage}
        onChange={(event) => setSnapshotMessage(event.target.value)}
        // A commit title is one line: Enter adds no line break and never commits by itself.
        onKeyDown={(event) => {
          if (event.key === "Enter" && !isImeComposing(event)) event.preventDefault();
        }}
        placeholder={predictedSubject}
        aria-label={t("messageLabel")}
        className={fieldClass({ multiline: true, size: "md", className: "w-full resize-none font-mono text-label leading-label break-all" })}
      />
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
        {/* A saved origin can take the send too: its first send sets the upstream. */}
        <Checkbox
          data-testid="atlas-git-push-optin"
          checked={pushOptIn}
          disabled={!upstream && remoteState !== "never-sent"}
          onChange={(event) => setPushOptIn(event.target.checked)}
          label={t("pushOptIn")}
        />
        <span className="flex-1" />
        <Button
          variant="ghost"
          size="sm"
          data-testid="atlas-git-cancel-button"
          disabled={snapshotting}
          onClick={onCancel}
          className={CONFIRM_PLACEMENT}
        >
          {t("cancelButton")}
        </Button>
        <Button
          variant="primary"
          size="sm"
          data-testid="atlas-git-confirm-button"
          disabled={snapshotting}
          onClick={onConfirm}
          className={CONFIRM_PLACEMENT}
        >
          {snapshotting ? t("snapshotRunning") : t("confirmButton")}
        </Button>
      </div>
      <p className="text-caption leading-caption text-[color:var(--color-text-quaternary)]">
        {upstream
          ? t("pushOptInHint", { upstream })
          : remoteState === "never-sent"
            ? t("pushOptInFirstHint", { branch: branch ?? "" })
            : remoteState === "detached"
              ? t("pushDetachedHint")
              : remoteState === "no-remote"
                ? t("pushNoUpstream")
                : t("upstreamUnknown")}
      </p>
      <p className="flex items-start gap-1.5 text-caption leading-caption text-[color:var(--color-text-tertiary)]">
        <ShieldCheck size={ICON_SIZE.sm} aria-hidden className="mt-px shrink-0" />
        <span>{t("track.composer.scope", { count: changeCount })}</span>
      </p>
    </div>
  );
}

/** The words for one commit's outcome: one sentence each, a failed send with git's reason. */
function snapshotResultText(
  t: Translator,
  result: GitSnapshotResult,
  fallbackCount: number,
  pushFailure: string | null,
): string {
  // A missing `counts` field from Rust falls back to the list's count; every ICU argument is passed.
  const count = result.counts?.total ?? fallbackCount;
  const remote = result.push?.remoteUrl ?? "";
  const saved = result.committed ? t("snapshotDone", { count }) : t("snapshotNoChanges");
  if (!result.push) return saved;
  if (result.push.pushed) return result.committed ? t("pushDone", { count, upstream: remote }) : t("remoteDonePush");
  return `${saved} · ${pushFailure ?? t("pushFailed", { count, remote })}`;
}

/**
 * A commit's result or failure, one line in the legend row under the track. When the press that caused it is gone
 * (the composer closed), the line takes focus instead of `<body>`.
 */
export function SnapshotOutcome({
  t,
  result,
  error,
  fallbackCount,
  pushFailure,
}: {
  t: Translator;
  result: GitSnapshotResult | null;
  error: string | null;
  fallbackCount: number;
  pushFailure: string | null;
}) {
  const ref = useRef<HTMLParagraphElement | null>(null);
  const text = error ?? (result ? snapshotResultText(t, result, fallbackCount, pushFailure) : null);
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
      data-testid={error ? "atlas-git-snapshot-error" : "atlas-git-snapshot-result"}
      className={cn(
        "git-fade-in max-w-full min-w-0 text-label leading-label focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]",
        error ? "wrap-anywhere text-pretty text-[color:var(--color-danger-text)]" : "truncate text-[color:var(--color-text-tertiary)]",
      )}
    >
      {text}
    </p>
  );
}
