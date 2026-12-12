import { useRef, type Ref } from "react";
import { cn } from "@/shared/lib/cn";
import { Tooltip } from "@/shared/ui/hints/tooltip";
import { StateMark } from "@/shared/ui/marks/state-mark";
import type { GitRemoteState, RemoteAction } from "../../lib/remote-state";
import type { CopyTranslate } from "../../lib/translator";
import type { InactiveReason, StationId, TrackModel, Transition } from "../../model/track-model";
import { LocalEnd, OperationFact, RemoteCheck, RemoteEnd } from "./track-ends";
import { TrackAction } from "./TrackAction";
import { TrackStation } from "./TrackStation";

/** The ends take what their words need up to a cap; the lanes take the rest. */
const TRACK_GRID =
  "lg:grid-cols-[fit-content(110px)_minmax(0,1fr)_fit-content(190px)] lg:grid-rows-[var(--git-lane-h)_var(--git-lane-h)_auto] lg:gap-x-4 xl:grid-cols-[fit-content(132px)_minmax(0,1fr)_fit-content(236px)] xl:gap-x-5";
/**
 * Both lanes in one grid, so a station and the press under it share a column line: arrowhead,
 * first station, connector, Commit, the stretch, second station, connector, Push, gap, arrowhead.
 * Push's connector keeps 48px below xl so the sending packet travels instead of twitching.
 */
const LANES_GRID =
  "grid-cols-[10px_auto_28px_auto_minmax(12px,1fr)_auto_48px_auto_8px_10px] xl:grid-cols-[10px_auto_72px_auto_minmax(12px,1fr)_auto_72px_auto_8px_10px]";
/** A lane's line runs under its whole row; everything on it sits above, on a canvas fill. */
const LANE_LINE = "pointer-events-none z-0 col-span-full h-0 self-center justify-self-stretch border-t";

/** Ids of the timeline sections a station's press moves focus to. */
export const timelineSectionId = (station: StationId) => `atlas-git-timeline-${station}`;

const INACTIVE_KEY: Readonly<Record<InactiveReason, string>> = {
  "nothing-edited": "track.nothingEdited",
  busy: "track.busyWait",
  "merge-in-progress": "track.mergeWait",
  "rebase-in-progress": "track.rebaseWait",
};

/**
 * Where the work is, as a track between this computer and the remote: what is edited, committed
 * here, and only on the remote, each a station that carries its count once; Commit, Push and Pull
 * sit on the lanes where their transitions happen. Every write is its own press.
 */
export function SyncTrack({
  t,
  model,
  folderName,
  branch,
  headShortHash,
  upstream,
  remoteState,
  ahead,
  behind,
  pendingCount,
  currentStation,
  confirming,
  commitRef,
  onCommit,
  onRemoteAction,
  onStation,
  drawnSections,
  pushOutside,
  remoteOpen,
  setRemoteOpen,
  checkedAgo,
  outsideFolder,
  results,
}: {
  t: CopyTranslate;
  model: TrackModel;
  folderName: string;
  branch: string | null;
  headShortHash: string | null;
  upstream: string | null;
  remoteState: GitRemoteState;
  ahead: number | null;
  behind: number | null;
  pendingCount: number;
  currentStation: StationId | null;
  confirming: boolean;
  commitRef: Ref<HTMLButtonElement>;
  onCommit: () => void;
  onRemoteAction: (kind: RemoteAction) => void;
  onStation: (station: StationId) => void;
  /** The stations whose section the timeline draws: each controls its section only then. */
  drawnSections: ReadonlySet<StationId>;
  /**
   * Commits only here that the folder's list leaves out, which Push also sends; `"maybe"` when an
   * older bridge cannot say which, `null` when there are none or it is unknown.
   */
  pushOutside: number | "maybe" | null;
  remoteOpen: boolean;
  setRemoteOpen: (open: boolean) => void;
  checkedAgo: string | null;
  /** The folder is not the repository's root: Pull's caption says files outside it may change. */
  outsideFolder: boolean;
  /** The last action's result, at the result band's right, where it moves nothing. */
  results: React.ReactNode;
}) {
  const orderText = (transition: Transition) =>
    transition.order !== null ? t("track.orderStep", { order: transition.order }) : null;
  const inactiveText = (transition: Transition) =>
    transition.inactiveWhy ? t(INACTIVE_KEY[transition.inactiveWhy]) : null;
  const stationName = (count: number | null, word: string, state: string) =>
    t("track.stationName", { count: count === null ? "–" : count, word, state });

  const { stations, commit, push, pull } = model;
  // The counts live on the stations; a press names only its verb.
  const commitIdle = t("confirmButton");
  const commitLabel = commit.busy ? t("snapshotRunning") : commitIdle;
  const pushIdle = remoteState === "never-sent" ? t("dockSendBranch") : t("remotePush");
  const pushLabel = push?.busy ? t("track.pushing") : pushIdle;
  const pullCount = behind && behind > 0 ? behind : null;
  const pullText = pull?.busy ? t("track.pulling") : t("track.pullLabel");
  const pushOutsideText =
    pushOutside === "maybe"
      ? t("track.pushOutsideMaybe")
      : pushOutside && pushOutside > 0
        ? t("track.pushOutside", { count: pushOutside })
        : null;
  const pushWhy =
    model.pushCaption === "push-after-pull"
      ? t("track.pushAfterPull")
      : model.pushCaption === "first-send"
        ? t("track.firstSendWhy")
        : null;
  const pushCaption = [pushWhy, pushOutsideText].filter(Boolean).join(" · ") || null;
  const pushHint =
    remoteState === "never-sent"
      ? pendingCount > 0
        ? t("remotePushCommitsFirstHint", { count: pendingCount })
        : t("sendBranchHint", { branch: branch ?? "" })
      : pendingCount > 0
        ? t("remotePushCommitsFirstHint", { count: pendingCount })
        : ahead && ahead > 0
          ? t("remotePushHint", { ahead })
          : ahead === 0
            ? t("remotePushNoneHint")
            : t("remotePushUnknownHint");

  const pushRef = useRef<HTMLButtonElement | null>(null);
  // Commits only here that the folder's list does not hold have no row to show: Push is their action.
  const pressUnpushed = () => {
    if (!drawnSections.has("unpushed") && stations.unpushed.count && pushRef.current) pushRef.current.focus();
    else onStation("unpushed");
  };

  const editedWord = t("track.editedWord");
  const editedState = t("track.editedState");
  const unpushedWord = t("track.commitsWord", { count: stations.unpushed.count ?? 0 });
  // With a remote but no upstream nothing says which commits it holds: the station claims none.
  const unpushedState = stations.unpushed.count === null ? t("track.unpushedUnknown") : t("track.unpushedState");
  const remoteWord = t("track.commitsWord", { count: stations.remote?.count ?? 0 });
  const remoteOnlyState = t("track.remoteOnlyState");
  const held = model.plate === "merge-in-progress" || model.plate === "rebase-in-progress" ? model.plate : null;

  return (
    <section
      aria-label={t("track.aria")}
      data-testid="atlas-git-track"
      data-clean={model.clean ? "true" : undefined}
      className={cn("grid flex-none grid-cols-1 gap-y-2 lg:gap-y-0", TRACK_GRID)}
    >
      <div className="flex min-w-0 lg:col-start-1 lg:row-start-1">
        <LocalEnd
          t={t}
          folderName={folderName}
          branch={branch}
          headShortHash={headShortHash}
          detached={remoteState === "detached"}
        />
      </div>
      <div
        data-testid="git-track-lanes"
        className={cn(
          "grid min-w-0 grid-rows-[var(--git-lane-h)_var(--git-lane-h)] items-center justify-items-start lg:col-start-2 lg:row-span-2 lg:row-start-1",
          LANES_GRID,
        )}
      >
        <span
          aria-hidden
          data-lane="outbound"
          className={cn(LANE_LINE, "row-start-1 border-[color:var(--color-indigo-line-a32)]")}
        />
        <div className="relative z-[1] col-start-2 row-start-1">
          <TrackStation
            station={stations.pending}
            word={editedWord}
            state={editedState}
            accessibleName={stationName(stations.pending.count, editedWord, editedState)}
            current={currentStation === "pending"}
            controls={drawnSections.has("pending") ? timelineSectionId("pending") : undefined}
            onPress={() => onStation("pending")}
          />
        </div>
        <div className="relative z-[1] col-start-4 row-start-1">
          <TrackAction
            ref={commitRef}
            testId="atlas-git-snapshot-button"
            transition={commit}
            label={<SteadyLabel idle={commitIdle} busy={t("snapshotRunning")} isBusy={commit.busy} />}
            labelText={commitLabel}
            caption={null}
            captionAt="start"
            orderText={orderText(commit)}
            inactiveText={inactiveText(commit)}
            hint={commit.inactiveWhy === "nothing-edited" ? t("track.nothingEdited") : t("scopeNotice")}
            command="git commit"
            primary
            pressedRing={confirming}
            expanded={confirming}
            onPress={onCommit}
          />
        </div>
        <div className="relative z-[1] col-start-6 row-start-1">
          <TrackStation
            station={stations.unpushed}
            word={unpushedWord}
            state={unpushedState}
            accessibleName={stationName(stations.unpushed.count, unpushedWord, unpushedState)}
            current={currentStation === "unpushed"}
            controls={drawnSections.has("unpushed") ? timelineSectionId("unpushed") : undefined}
            onPress={pressUnpushed}
          />
        </div>
        <span className="relative col-start-7 row-start-1 self-stretch justify-self-stretch">
          {model.packet === "outbound" ? <TrackPacket direction="outbound" /> : null}
        </span>
        {push ? (
          <div className="relative z-[1] col-start-8 row-start-1">
            <TrackAction
              ref={pushRef}
              testId="atlas-git-remote-push"
              transition={push}
              label={<SteadyLabel isBusy={push.busy} busy={t("track.pushing")} idle={pushIdle} />}
              labelText={pushLabel}
              caption={pushCaption}
              captionAt="end"
              orderText={orderText(push)}
              inactiveText={inactiveText(push)}
              hint={pushHint}
              command={remoteState === "never-sent" ? `git push -u origin ${branch ?? ""}` : "git push"}
              onPress={() => onRemoteAction("push")}
            />
          </div>
        ) : remoteState === "detached" || remoteState === "unknown" ? (
          <div className="relative z-[1] col-start-8 row-start-1">
            <Tooltip
              side="bottom"
              content={
                remoteState === "detached" ? t("dockDetached", { commit: headShortHash ?? "HEAD" }) : t("upstreamUnknown")
              }
            >
              <span
                tabIndex={0}
                data-testid="git-track-push-fact"
                className="flex h-8 items-center rounded-[var(--radius-chip)] border border-dashed border-[color:var(--color-border-soft)] bg-[color:var(--color-canvas)] px-2.5 text-label leading-label whitespace-nowrap text-[color:var(--color-text-tertiary)]"
              >
                {remoteState === "detached" ? t("track.noBranch") : t("track.noTarget")}
              </span>
            </Tooltip>
          </div>
        ) : null}
        {push ? <LaneEnd direction="out" className="col-start-10 row-start-1" /> : null}

        {pull && stations.remote ? (
          <>
            <span
              aria-hidden
              data-lane="inbound"
              className={cn(LANE_LINE, "row-start-2 border-dashed border-[color:var(--color-indigo-line-a54)]")}
            />
            <LaneEnd direction="in" className="col-start-1 row-start-2" />
            <div className="relative z-[1] col-start-2 row-start-2 ml-2">
              <TrackAction
                testId="atlas-git-remote-pull"
                transition={pull}
                label={<SteadyLabel isBusy={pull.busy} busy={t("track.pulling")} idle={t("track.pullLabel")} />}
                labelText={pullText}
                // Pull changes the whole repository; only a folder inside one needs telling.
                caption={outsideFolder ? t("track.pullWhy") : null}
                captionAt="start"
                orderText={orderText(pull)}
                inactiveText={inactiveText(pull)}
                hint={pullCount ? t("remotePullHint", { behind: pullCount }) : t("remotePullUnknownHint")}
                command="git pull"
                onPress={() => onRemoteAction("pull")}
              />
            </div>
            <span className="relative col-start-5 row-start-2 self-stretch justify-self-stretch">
              {model.packet === "inbound" ? <TrackPacket direction="inbound" /> : null}
            </span>
            <div className="relative z-[1] col-start-6 row-start-2">
              <TrackStation
                station={stations.remote}
                word={remoteWord}
                state={remoteOnlyState}
                accessibleName={stationName(stations.remote.count, remoteWord, remoteOnlyState)}
                current={currentStation === "remote"}
                controls={drawnSections.has("remote") ? timelineSectionId("remote") : undefined}
                onPress={() => onStation("remote")}
              />
            </div>
          </>
        ) : null}
      </div>
      <div className="flex min-w-0 lg:col-start-3 lg:row-start-1">
        <RemoteEnd t={t} fact={model.plate} remoteState={remoteState} upstream={upstream} />
      </div>
      <div className="flex min-w-0 lg:col-start-3 lg:row-start-2">
        <RemoteCheck
          t={t}
          fact={model.plate}
          remoteState={remoteState}
          checkedAgo={checkedAgo}
          stale={model.plateStale}
          checkBusy={model.plate === "checking"}
          checkInactive={model.plate === "pulling" || model.plate === "pushing" || commit.busy}
          remoteOpen={remoteOpen}
          onCheck={() => onRemoteAction("fetch")}
          onToggleConnect={() => setRemoteOpen(!remoteOpen)}
        />
      </div>
      {/* A result appears at the right of a band that is always there, so it moves nothing. */}
      <div className="flex min-h-5 min-w-0 items-start gap-x-6 lg:col-span-3 lg:row-start-3">
        {held ? (
          // Pull's caption hangs into this band's top; the stopped operation starts below it.
          <div className="min-w-0 flex-1 pt-4">
            <OperationFact t={t} fact={held} />
          </div>
        ) : null}
        <div className="ml-auto flex max-w-[60%] min-w-0 flex-col items-end gap-0.5 pb-1 text-right">{results}</div>
      </div>
    </section>
  );
}

/**
 * A button label that keeps one width through its idle and busy words: both share one grid cell
 * and only the current one is visible, so pressing never moves the lane around it.
 */
function SteadyLabel({ idle, busy, isBusy }: { idle: React.ReactNode; busy: string; isBusy: boolean }) {
  return (
    <span className="inline-grid">
      <span aria-hidden={isBusy || undefined} className={cn("col-start-1 row-start-1 inline-flex items-center justify-center gap-1", isBusy && "invisible")}>
        {idle}
      </span>
      <span aria-hidden={!isBusy || undefined} className={cn("col-start-1 row-start-1 text-center", !isBusy && "invisible")}>
        {busy}
      </span>
    </span>
  );
}

function LaneEnd({ direction, className }: { direction: "in" | "out"; className: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 10 10"
      className={cn("relative z-[1] size-2.5 flex-none bg-[color:var(--color-canvas)] text-[color:var(--color-indigo-line-a90)]", className)}
    >
      <path d={direction === "out" ? "M1 1.5 8 5 1 8.5" : "M9 1.5 2 5 9 8.5"} fill="none" stroke="currentColor" strokeWidth={1.2} />
    </svg>
  );
}

/**
 * The mark that travels while a transfer runs, in the stretch of lane that leads into its button:
 * a half mark from the committed station toward Push, a diamond from the remote station toward
 * Pull. It never crosses a station's words; reduced motion rests it mid-stretch.
 */
function TrackPacket({ direction }: { direction: "inbound" | "outbound" }) {
  return (
    <span aria-hidden className="pointer-events-none absolute inset-y-0 right-2 left-2">
      <span
        data-testid="git-track-packet"
        data-direction={direction}
        className="motion-git-packet absolute inset-0 flex items-center"
      >
        <StateMark
          shape={direction === "inbound" ? "diamond" : "half"}
          className="-translate-x-1/2 rounded-full bg-[color:var(--color-canvas)]"
        />
      </span>
    </span>
  );
}
