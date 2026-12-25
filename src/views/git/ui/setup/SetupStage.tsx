import { FolderOpen, RefreshCw } from "lucide-react";
import { useTranslations } from "use-intl";

import { useChangesSinceBaseline } from "@/features/vault-ontology";
import type { CopyFeedbackState } from "@/shared/lib/clipboard/use-copy-feedback";
import { hostPlatformFrom } from "@/shared/lib/desktop-shell/host-platform";
import { gitInstallGuide } from "@/shared/lib/git/git-install-guide";
import { Button, controlClass } from "@/shared/ui";
import { BrandPortrait } from "@/shared/ui/marks/moru/brand-portrait";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import { SETUP_ACTION_PLACEMENT, SetupFrame, SessionChangeSummary } from "./setup-panels";

/** No Git on this computer: why, where to get it and a press that looks again (the degradation card of `surfaces.md`). */
export function NotInstalled({ onRecheck }: { onRecheck: () => void }) {
  const t = useTranslations("atlasGit");
  const guide = gitInstallGuide(hostPlatformFrom(navigator.platform || navigator.userAgent));
  const options = [guide.primary, ...guide.alternatives];
  return (
    <SetupFrame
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
  onClick={onRecheck}
          className={SETUP_ACTION_PLACEMENT}
        >
          <RefreshCw size={ICON_SIZE.md} aria-hidden />
          {t("install.recheck")}
        </Button>
      </div>
    </SetupFrame>
  );
}

/** The folder's changes could not be read; the press sits where every setup press does. */
export function Unreadable({ reason, onRetry }: { reason: string | null; onRetry: () => void }) {
  const t = useTranslations("atlasGit");
  return (
    <SetupFrame
      step={null}
      state="error"
      figure={<BrandPortrait expression="curious" />}
      title={t("loadError")}
      body={<>
        {reason ? <span className="block break-words">{reason}</span> : null}
        <span className="block">{t("loadErrorNext")}</span>
      </>}
      note={t("scopeNotice")}
    >
      <div className="flex flex-col items-center gap-3" data-testid="atlas-git-load-error">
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

/** An open folder that is Git's own: a repository made in it would take the place of the one it holds. */
export function GitDataFolder({ onPick }: { onPick: () => void }) {
  const t = useTranslations("atlasGit");
  return (
    <SetupFrame step={null} state="git-data" title={t("gitData.title")} body={t("gitData.body")}>
      <Button variant="primary" size="sm" data-testid="atlas-git-pick-other" onClick={onPick} className={SETUP_ACTION_PLACEMENT}>
        <FolderOpen size={ICON_SIZE.md} aria-hidden />
        {t("noVaultAction")}
      </Button>
    </SetupFrame>
  );
}

/** An open folder outside any repository. The press makes one there; nothing starts it but the press. */
export function NotInitialized({
  running,
  error,
  copyState,
  onInit,
  onCopyCommand,
}: {
  running: boolean;
  error: string | null;
  copyState: CopyFeedbackState;
  onInit: () => void;
  onCopyCommand: () => void;
}) {
  const t = useTranslations("atlasGit");
  const changeset = useChangesSinceBaseline();
  return (
    <SetupFrame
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
            disabled={running}
            onClick={onInit}
            className={SETUP_ACTION_PLACEMENT}
          >
            {running ? t("initRunning") : t("initButton")}
          </Button>
          <Button
            variant="outline"
            size="sm"
            data-testid="atlas-git-init-copy"
            title={t("initTerminalHint")}
            onClick={onCopyCommand}
            className={SETUP_ACTION_PLACEMENT}
          >
            {copyState === "copied"
              ? t("copied")
              : copyState === "failed"
                ? t("copyFailed")
                : t("initTerminalButton")}
          </Button>
        </div>

        {error ? (
          <p
            className="git-fade-in text-label text-[color:var(--color-danger-text)]"
            data-testid="atlas-git-init-error"
          >
            {error}
          </p>
        ) : null}

        {/* Even without git, what changed this session is known from the per-vault baseline. */}
        <SessionChangeSummary
          changeset={changeset}
          title={t("initSessionTitle")}
        />
      </div>
    </SetupFrame>
  );
}
