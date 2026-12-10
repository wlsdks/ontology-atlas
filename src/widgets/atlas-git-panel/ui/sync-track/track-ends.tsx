import { RefreshCw } from "lucide-react";
import { cn } from "@/shared/lib/cn";
import { Button } from "@/shared/ui";
import { Tooltip } from "@/shared/ui/hints/tooltip";
import { StateMark } from "@/shared/ui/marks/state-mark";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import type { GitRemoteState } from "../../lib/remote-state";
import type { CopyTranslate } from "../../lib/translator";
import type { PlateFact } from "../../model/track-model";

const END = "relative z-[1] flex min-w-0 flex-col justify-center gap-0.5";
const END_LABEL = "truncate text-label leading-label text-[color:var(--color-text-tertiary)]";
const END_NAME =
  "truncate font-mono text-body leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]";
const FACT = "text-label leading-label text-[color:var(--color-text-tertiary)]";

/** This computer's end of the track: the branch, or the commit a detached HEAD stands on. */
export function LocalEnd({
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
  const name = detached ? headShortHash : branch;
  return (
    <div data-testid="git-track-local" className={END}>
      <span className={END_LABEL}>{t("track.local")}</span>
      {name ? (
        <span
          data-testid="git-track-local-ref"
          className={END_NAME}
          title={[folderName, branch, headShortHash].filter(Boolean).join(" · ")}
        >
          {name}
        </span>
      ) : null}
    </div>
  );
}

/** The remote's end of the track: where the shared copy is, or that there is none yet. */
export function RemoteEnd({
  t,
  fact,
  remoteState,
  upstream,
}: {
  t: CopyTranslate;
  fact: PlateFact;
  remoteState: GitRemoteState;
  upstream: string | null;
}) {
  return (
    <div data-testid="git-track-remote" data-plate={fact} className={END}>
      <span className={END_LABEL}>{t("track.remoteBare")}</span>
      {upstream ? (
        <span className={END_NAME} title={upstream}>
          {upstream}
        </span>
      ) : null}
      {remoteState === "no-remote" ? (
        <span
          data-testid="atlas-git-remote-state"
          data-remote-state={remoteState}
          className="text-label leading-label text-[color:var(--color-text-secondary)]"
        >
          {t("noUpstream")}
        </span>
      ) : null}
    </div>
  );
}

/**
 * Under the remote's end: "Check again" (fetch) and one fact about the counts it refreshes.
 * Without a remote it is the door to connect one; with no branch to compare, the sentence why.
 */
export function RemoteCheck({
  t,
  fact,
  remoteState,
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
  checkedAgo: string | null;
  /** The counts come from a check before this session: no success ink, worded as of then. */
  stale: boolean;
  checkBusy: boolean;
  checkInactive: boolean;
  remoteOpen: boolean;
  onCheck: () => void;
  onToggleConnect: () => void;
}) {
  if (remoteState === "no-remote") {
    return (
      <div className="flex min-w-0 items-center">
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
      </div>
    );
  }
  if (remoteState !== "tracking") {
    return (
      <p
        data-testid="atlas-git-remote-state"
        data-remote-state={remoteState}
        className="line-clamp-3 min-w-0 self-center text-label leading-label text-[color:var(--color-text-secondary)]"
      >
        {remoteState === "never-sent"
          ? t("neverSent")
          : remoteState === "detached"
            ? t("detachedHead")
            : t("upstreamUnknown")}
      </p>
    );
  }
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 self-center">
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
            checkInactive && "cursor-default text-[color:var(--color-text-tertiary)] hover:border-transparent hover:bg-transparent",
          )}
        >
          <RefreshCw size={ICON_SIZE.sm} aria-hidden className="shrink-0" />
          {checkBusy ? t("remoteBusy") : t("track.check")}
        </Button>
      </Tooltip>
      <CheckFact t={t} fact={fact} checkedAgo={checkedAgo} stale={stale} />
    </div>
  );
}

/** The one fact beside "Check again"; the stations already carry the counts. */
function CheckFact({
  t,
  fact,
  checkedAgo,
  stale,
}: {
  t: CopyTranslate;
  fact: PlateFact;
  checkedAgo: string | null;
  stale: boolean;
}) {
  if (fact === "counts-unknown") {
    return (
      <span data-testid="atlas-git-counts-unknown" className={cn(FACT, "min-w-0 wrap-anywhere")}>
        {t("track.countsUnknown")}
      </span>
    );
  }
  if (fact === "same") {
    return (
      <span
        data-testid="atlas-git-divergence"
        data-stale={stale ? "true" : undefined}
        className="flex min-w-0 items-center gap-x-1.5 text-label leading-label text-[color:var(--color-text-secondary)]"
      >
        <StateMark shape="check" className={stale ? undefined : "text-[color:var(--color-status-success)]"} />
        {/* Wraps rather than clips: the remote column is narrow and a CJK sentence is long. */}
        <span className="min-w-0 wrap-anywhere">
          {t("track.same")}
          {stale ? <span className="text-[color:var(--color-text-tertiary)]"> · {t("track.asOfLastCheck")}</span> : null}
        </span>
      </span>
    );
  }
  const text =
    fact === "pulling"
      ? t("track.pullingWhole")
      : fact === "pushing"
        ? t("track.pushing")
        : fact === "send-receive"
          ? stale
            ? t("track.asOfLastCheck")
            : checkedAgo
              ? t("track.checkedAgo", { when: checkedAgo })
              : null
          : null;
  if (!text) return null;
  return (
    <span data-testid="atlas-git-divergence" data-stale={stale ? "true" : undefined} className={cn(FACT, "min-w-0 wrap-anywhere")}>
      {text}
    </span>
  );
}

/** A merge or rebase git stopped in: every press waits, and the way out is named. */
export function OperationFact({ t, fact }: { t: CopyTranslate; fact: "merge-in-progress" | "rebase-in-progress" }) {
  return (
    <span
      data-testid="atlas-git-operation"
      data-operation={fact}
      className="flex min-w-0 items-start gap-1.5 text-left text-label leading-label text-[color:var(--color-text-secondary)]"
    >
      <StateMark shape="conflict" className="mt-[2px]" />
      <span>{fact === "merge-in-progress" ? t("track.mergeInProgress") : t("track.rebaseInProgress")}</span>
    </span>
  );
}
