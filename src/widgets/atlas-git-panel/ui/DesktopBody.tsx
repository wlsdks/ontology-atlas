import type { CopyFeedbackState } from "@/shared/lib/clipboard/use-copy-feedback";
import { RefreshCw } from "lucide-react";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import type { GraphChanges } from "@/shared/lib/open-vault/graph-protocol";
import { gitHostPlatformFrom, gitInstallGuide } from "@/shared/lib/git/git-install-guide";
import { Button, controlClass } from "@/shared/ui";
import { BrandPortrait } from "@/shared/ui/marks/moru/brand-portrait";
import { SETUP_ACTION_PLACEMENT, SetupFrame, SessionChangeSummary } from "./setup-panels";
import { RemoteResultLine } from "./remote-controls";
import { GitWorkbench, type GitWorkbenchProps } from "./GitWorkbench";

/**
 * The stage: only `workbench` can record. `loading` and `error` use the setup frame too,
 * since waiting or re-checking is all the user can do.
 */
export type GitStage = "no-vault" | "loading" | "not-installed" | "error" | "not-initialized" | "workbench";

export interface DesktopBodyProps extends GitWorkbenchProps {
  hostPlatformHint: string;
  onRecheckGit: () => void;
  stage: Extract<GitStage, "not-installed" | "error" | "not-initialized" | "workbench">;
  loadErrorText: string | null;
  onRetry: () => void;
  initRunning: boolean;
  initError: string | null;
  initCopyState: CopyFeedbackState;
  onInit: () => void;
  onCopyInitCommand: () => void;
  sessionChangeset: GraphChanges | null;
}

export function DesktopBody(props: DesktopBodyProps) {
  const {
    t,
    stage,
    hostPlatformHint,
    onRecheckGit,
    loadErrorText,
    onRetry,
    initRunning,
    initError,
    initCopyState,
    onInit,
    onCopyInitCommand,
    sessionChangeset,
    remoteActionNotice,
    remoteActionError,
  } = props;

  if (stage === "not-installed") {
    /*
     * The degradation card (`surfaces.md`): why (`install.title`, `install.body`), where
     * (`gitInstallGuide(platform)` command and download link, prefixed ↗ per design.md), and
     * re-check (`install.recheck`).
     */
    const guide = gitInstallGuide(gitHostPlatformFrom(hostPlatformHint));
    const options = [guide.primary, ...guide.alternatives];
    return (
      <SetupFrame
        t={t}
        step={null}
        state="error"
        title={t("install.title")}
        body={t("install.body")}
        note={t("scopeNotice")}
      >
        <div className="flex flex-col items-center gap-3" data-testid="atlas-git-not-installed">
          <ul className="flex flex-col items-center gap-2">
            {options.map((option) => (
              <li key={option.labelKey} className="flex items-center gap-2">
                <span className="text-label text-[color:var(--color-text-tertiary)]">
                  {t(option.labelKey)}
                </span>
                {option.command ? (
                  <code className="rounded-[var(--radius-chip)] bg-[color:var(--color-overlay-1)] px-2 py-0.5 font-mono text-label text-[color:var(--color-text-secondary)]">
                    {option.command}
                  </code>
                ) : option.href ? (
                  <a
                    href={option.href}
                    target="_blank"
                    rel="noreferrer noopener"
                    data-testid="atlas-git-install-download"
                    className={controlClass({ shape: "link", tone: "accent", className: "rounded-[var(--radius-chip)] px-1 underline-offset-2 hover:underline" })}
                  >
                    ↗ {option.href}
                  </a>
                ) : null}
              </li>
            ))}
          </ul>
          <Button
            variant="outline"
            size="sm"
            data-testid="atlas-git-install-recheck"
            onClick={() => {
              onRecheckGit();
            }}
            className={SETUP_ACTION_PLACEMENT}
          >
            <RefreshCw size={ICON_SIZE.md} aria-hidden />
            {t("install.recheck")}
          </Button>
        </div>
      </SetupFrame>
    );
  }

  if (stage === "error") {
    // An error must not be a dead end either — a re-check button sits in the same
    // place, so the user can recover without leaving the app once the folder is back.
    return (
      <SetupFrame
        t={t}
        step={null}
        state="error"
        figure={<BrandPortrait expression="curious" />}
        title={t("loadError")}
        body={<>
          {loadErrorText ? <span className="block break-words">{loadErrorText}</span> : null}
          <span className="block">{t("loadErrorNext")}</span>
        </>}
        note={t("scopeNotice")}
      >
        <div className="flex flex-col items-center gap-3" data-testid="atlas-git-load-error">
          <RemoteResultLine notice={remoteActionNotice} error={remoteActionError} />
          <Button
            variant="outline"
            size="sm"
            data-testid="atlas-git-retry"
            onClick={onRetry}
            className={SETUP_ACTION_PLACEMENT}
          >
            <RefreshCw size={ICON_SIZE.md} aria-hidden />
            {t("retryButton")}
          </Button>
        </div>
      </SetupFrame>
    );
  }
  if (stage === "not-initialized") {
    // A press in a folder the person chose is not automatic execution, so init is offered here
    // instead of sending them to a terminal; `startTracking` holds the click-only rule.
    return (
      <SetupFrame
        t={t}
        step={3}
        state="not-initialized"
        title={t("notInitialized")}
        body={t("notInitializedHint")}
        note={t("initEscape")}
      >
        <div className="flex w-full flex-col items-center gap-4" data-testid="atlas-git-not-initialized">
          <p className="text-body leading-body text-[color:var(--color-text-tertiary)]">
            {t("initWhatHappens")}
          </p>

          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button
              variant="primary"
              size="sm"
              data-testid="atlas-git-init"
              disabled={initRunning}
              onClick={onInit}
              className={SETUP_ACTION_PLACEMENT}
            >
              {initRunning ? t("initRunning") : t("initButton")}
            </Button>
            <Button
              variant="outline"
              size="sm"
              data-testid="atlas-git-init-copy"
              title={t("initTerminalHint")}
              onClick={onCopyInitCommand}
              className={SETUP_ACTION_PLACEMENT}
            >
              {initCopyState === "copied"
                ? t("copied")
                : initCopyState === "failed"
                  ? t("copyFailed")
                  : t("initTerminalButton")}
            </Button>
          </div>

          {initError ? (
            <p
              className="git-fade-in text-label text-[color:var(--color-danger-text)]"
              data-testid="atlas-git-init-error"
            >
              {initError}
            </p>
          ) : null}

          {/* Even without git, what changed this session is known from the per-vault baseline. */}
          <SessionChangeSummary
            t={t}
            changeset={sessionChangeset}
            title={t("initSessionTitle")}
          />
        </div>
      </SetupFrame>
    );
  }

  return <GitWorkbench {...props} />;
}
