import { RefreshCw, ShieldCheck } from "lucide-react";
import { cn } from "@/shared/lib/cn";
import { Button } from "@/shared/ui";
import { Tooltip } from "@/shared/ui/hints/tooltip";
import { StateMark } from "@/shared/ui/marks/state-mark";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import type { GitRemoteState } from "../../lib/remote-state";
import type { CopyTranslate } from "../../lib/translator";
import type { PlateFact } from "../../model/track-model";

const PLATE =
  "relative z-[1] flex min-w-0 flex-col gap-0.5 rounded-[var(--radius-panel)] border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)] px-4 py-3.5";
const PLATE_CAPTION = "truncate text-label leading-label text-[color:var(--color-text-tertiary)]";

/** The folder on this computer: its name, branch and HEAD, and what a commit records. */
export function LocalPlate({
  t,
  folderName,
  branch,
  headShortHash,
  detached,
}: {
  t: CopyTranslate;
  folderName: string;
  branch: string | null;
  headShortHash: string | null;
  detached: boolean;
}) {
  const ref = detached ? headShortHash : [branch, headShortHash].filter(Boolean).join(" · ");
  return (
    <div data-testid="git-track-local" className={PLATE}>
      <span className={PLATE_CAPTION}>{t("track.local")}</span>
      <span className="truncate text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]" title={folderName}>
        {folderName}
      </span>
      {ref ? (
        <span data-testid="git-track-local-ref" className="truncate font-mono text-label leading-label text-[color:var(--color-text-tertiary)]">
          {ref}
        </span>
      ) : null}
      <span className="mt-auto flex items-start gap-1.5 pt-2 text-caption leading-caption text-[color:var(--color-text-tertiary)]">
        <ShieldCheck size={ICON_SIZE.sm} aria-hidden className="mt-px shrink-0" />
        <span>{t("track.scopeLocal")}</span>
      </span>
    </div>
  );
}

/**
 * Where the shared copy is and how this computer stands against it, with "Check again" (fetch).
 * Without a remote it is the door to connect one; detached or unknown, it states the fact.
 */
export function RemotePlate({
  t,
  fact,
  remoteState,
  upstream,
  ahead,
  behind,
  checkedAgo,
  stale,
  checkBusy,
  checkInactive,
  remoteOpen,
  onCheck,
  onToggleConnect,
}: {
  t: CopyTranslate;
  fact: PlateFact;
  remoteState: GitRemoteState;
  upstream: string | null;
  ahead: number;
  behind: number;
  checkedAgo: string | null;
  /** The counts come from a check before this session: no success ink, worded as of then. */
  stale: boolean;
  checkBusy: boolean;
  checkInactive: boolean;
  remoteOpen: boolean;
  onCheck: () => void;
  onToggleConnect: () => void;
}) {
  const busy = fact === "pulling" || fact === "pushing";
  return (
    <div data-testid="git-track-remote" data-plate={fact} className={PLATE}>
      <span className={PLATE_CAPTION}>{busy || remoteState !== "tracking" ? t("track.remoteBare") : t("track.remote")}</span>
      {upstream ? (
        <span className="truncate font-mono text-body-lg leading-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]" title={upstream}>
          {upstream}
        </span>
      ) : null}
      {remoteState === "tracking" ? (
        <>
          {fact === "merge-in-progress" || fact === "rebase-in-progress" ? (
            <OperationFact t={t} fact={fact} />
          ) : fact === "counts-unknown" ? (
            <span data-testid="atlas-git-counts-unknown" className="text-label leading-label text-[color:var(--color-text-tertiary)]">
              {t("track.countsUnknown")}
            </span>
          ) : fact === "same" ? (
            <span
              data-testid="atlas-git-divergence"
              data-stale={stale ? "true" : undefined}
              className="flex flex-wrap items-center gap-x-1.5 text-label leading-label text-[color:var(--color-text-secondary)]"
            >
              <StateMark shape="check" className={stale ? undefined : "text-[color:var(--color-status-success)]"} />
              {t("track.same")}
              {stale ? <span className="text-[color:var(--color-text-quaternary)]">· {t("track.asOfLastCheck")}</span> : null}
            </span>
          ) : (
            <span data-testid="atlas-git-divergence" data-stale={stale ? "true" : undefined} className="text-label leading-label text-[color:var(--color-text-tertiary)]">
              {fact === "pulling"
                ? t("track.pullingWhole")
                : fact === "pushing"
                  ? t("track.pushing")
                  : t("track.sendReceive", { ahead, behind })}
              {stale && fact === "send-receive" ? (
                <span className="text-[color:var(--color-text-quaternary)]"> · {t("track.asOfLastCheck")}</span>
              ) : null}
            </span>
          )}
          <span className="mt-auto flex min-w-0 items-center gap-2 pt-2">
            <Tooltip
              side="bottom"
              panelClassName="pointer-events-none"
              content={
                <span className="flex flex-col gap-0.5" data-testid="atlas-git-remote-fetch-hint">
                  <span>{t("remoteFetchHint")}</span>
                  <span className="font-mono text-[color:var(--color-text-tertiary)]">git fetch</span>
                </span>
              }
            >
              <Button
                variant="ghost"
                size="sm"
                data-testid="atlas-git-remote-fetch"
                aria-disabled={checkInactive ? "true" : undefined}
                aria-busy={checkBusy ? "true" : undefined}
                onClick={() => {
                  if (!checkInactive && !checkBusy) onCheck();
                }}
                className={cn(
                  "atlas-touch-floor -ml-2 gap-1.5 px-2",
                  checkInactive && "cursor-default text-[color:var(--color-text-quaternary)] hover:border-transparent hover:bg-transparent",
                )}
              >
                <RefreshCw size={ICON_SIZE.sm} aria-hidden className="shrink-0" />
                {checkBusy ? t("remoteBusy") : t("track.check")}
              </Button>
            </Tooltip>
            {checkedAgo && !checkBusy ? (
              <span className="truncate text-caption leading-caption text-[color:var(--color-text-quaternary)]">
                {t("track.checkedAgo", { when: checkedAgo })}
              </span>
            ) : null}
          </span>
        </>
      ) : (
        <>
          {fact === "merge-in-progress" || fact === "rebase-in-progress" ? <OperationFact t={t} fact={fact} /> : null}
          <span
            data-testid="atlas-git-remote-state"
            data-remote-state={remoteState}
            className="text-label leading-label text-[color:var(--color-text-secondary)]"
          >
            {remoteState === "no-remote"
              ? t("noUpstream")
              : remoteState === "never-sent"
                ? t("neverSent")
                : remoteState === "detached"
                  ? t("detachedHead")
                  : t("upstreamUnknown")}
          </span>
          {remoteState === "no-remote" ? (
            <span className="mt-auto flex pt-2">
              <Button
                variant="outline"
                size="sm"
                data-testid="atlas-git-remote-toggle"
                aria-expanded={remoteOpen}
                title={t("track.connectHint")}
                onClick={onToggleConnect}
                className="atlas-touch-floor"
              >
                {remoteOpen ? t("remoteToggleClose") : t("remoteToggle")}
              </Button>
            </span>
          ) : null}
        </>
      )}
    </div>
  );
}

/** A merge or rebase git stopped in: every press waits, and the way out is named. */
function OperationFact({ t, fact }: { t: CopyTranslate; fact: "merge-in-progress" | "rebase-in-progress" }) {
  return (
    <span data-testid="atlas-git-operation" data-operation={fact} className="flex items-start gap-1.5 text-label leading-label text-[color:var(--color-text-secondary)]">
      <StateMark shape="conflict" className="mt-[3px]" />
      <span>{fact === "merge-in-progress" ? t("track.mergeInProgress") : t("track.rebaseInProgress")}</span>
    </span>
  );
}
