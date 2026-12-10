import { useRef, type Ref } from "react";
import { cn } from "@/shared/lib/cn";
import { Tooltip } from "@/shared/ui/hints/tooltip";
import { StateMark } from "@/shared/ui/marks/state-mark";
import type { GitRemoteState, RemoteAction } from "../../lib/remote-state";
import type { CopyTranslate } from "../../lib/translator";
import type { InactiveReason, StationId, TrackModel, Transition } from "../../model/track-model";
import { LocalPlate, RemotePlate } from "./track-plates";
import { TrackAction } from "./TrackAction";
import { TrackLegend } from "./TrackLegend";
import { TrackStation, type StationConcept } from "./TrackStation";

/** Plate widths: 150 / 176 below 1280, 196 / 236 from it; the legend starts after the left plate. */
const TRACK_COLUMNS = "lg:grid-cols-[150px_minmax(0,1fr)_176px] xl:grid-cols-[196px_minmax(0,1fr)_236px]";
const LEGEND_INDENT = "lg:pl-[150px] xl:pl-[196px]";
const LANE =
  "relative flex h-[var(--git-lane-h)] min-w-0 items-center before:pointer-events-none before:absolute before:inset-x-0 before:top-1/2 before:border-t before:content-['']";
const LANE_GAP = "min-w-2 flex-[1_1_12px]";
/** A scope note inside a lane button's label: what the count beside it covers. */
const SCOPE_CHIP =
  "ml-1 inline-flex items-center gap-1 text-label leading-label font-normal text-[color:var(--color-text-tertiary)]";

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
 * here, and only on the remote, each a station of state marks; Commit, Push and Pull sit on the
 * lanes where their transitions happen. Every write is its own press.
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
  pendingConcepts,
  unpushedConcepts,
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
  showStale,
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
  pendingConcepts: readonly StationConcept[];
  unpushedConcepts: readonly StationConcept[];
  currentStation: StationId | null;
  confirming: boolean;
  commitRef: Ref<HTMLButtonElement>;
  onCommit: () => void;
  onRemoteAction: (kind: RemoteAction) => void;
  onStation: (station: StationId) => void;
  /** The stations whose section the timeline draws: each controls its section only then. */
  drawnSections: ReadonlySet<StationId>;
  /**
   * Commits only here that the folder's list leaves out, beside the repository-wide Push count;
   * `"maybe"` when an older bridge cannot say which, `null` when there are none or it is unknown.
   */
  pushOutside: number | "maybe" | null;
  remoteOpen: boolean;
  setRemoteOpen: (open: boolean) => void;
  checkedAgo: string | null;
  /** The folder is not the repository's root: Pull's caption says files outside it may change. */
  outsideFolder: boolean;
  showStale: boolean;
  /** The last action's result, at the legend row's right, where it moves nothing. */
  results: React.ReactNode;
}) {
  const orderText = (transition: Transition) =>
    transition.order !== null ? t("track.orderStep", { order: transition.order }) : null;
  const inactiveText = (transition: Transition) =>
    transition.inactiveWhy ? t(INACTIVE_KEY[transition.inactiveWhy]) : null;
  const stationName = (count: number | null, word: string, state: string) =>
    t("track.stationName", { count: count === null ? "–" : count, word, state });

  const { stations, commit, push, pull } = model;
  const commitIdle = pendingCount > 0 ? t("snapshotButton", { count: pendingCount }) : t("noChanges");
  const commitLabel = commit.busy ? t("snapshotRunning") : commitIdle;
  const pushIdle =
    remoteState === "never-sent"
      ? t("dockSendBranch")
      : ahead && ahead > 0
        ? `${t("remotePush")} ${ahead}`
        : t("remotePush");
  const pushOutsideText =
    pushOutside === "maybe"
      ? t("track.pushOutsideMaybe")
      : pushOutside && pushOutside > 0
        ? t("track.pushOutside", { count: pushOutside })
        : null;
  const pushLabel = push?.busy ? t("track.pushing") : pushIdle;
  const pullCount = behind && behind > 0 ? behind : null;
  const pullIdle = pullCount ? `${t("track.pullLabel")} ${pullCount}` : t("track.pullLabel");
  const pullText = pull?.busy ? t("track.pulling") : pullIdle;
  const pushCaption =
    model.pushCaption === "push-after-pull"
      ? t("track.pushAfterPull")
      : model.pushCaption === "first-send"
        ? t("track.firstSendWhy")
        : null;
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

  const unpushedWord = t("track.commitsWord", { count: stations.unpushed.count ?? 0 });
  // With a remote but no upstream nothing says which commits it holds: the station claims none.
  const unpushedState = stations.unpushed.count === null ? t("track.unpushedUnknown") : t("track.unpushedState");

  return (
    <div className="flex flex-none flex-col gap-2.5">
      <section
        aria-label={t("track.aria")}
        data-testid="atlas-git-track"
        data-clean={model.clean ? "true" : undefined}
        className={cn("grid grid-cols-1 gap-y-2 lg:gap-y-0", TRACK_COLUMNS)}
      >
        <LocalPlate
          t={t}
          folderName={folderName}
          branch={branch}
          headShortHash={headShortHash}
          detached={remoteState === "detached"}
        />
        <div className="grid min-w-0 auto-rows-[var(--git-lane-h)]">
          <div data-lane="outbound" className={cn(LANE, "before:border-[color:var(--color-indigo-line-a32)]")}>
            <span className="w-[18px] flex-none" />
            <TrackStation
              station={stations.pending}
              word={t("track.editedWord")}
              state={t("track.editedState")}
              accessibleName={stationName(stations.pending.count, t("track.editedWord"), t("track.editedState"))}
              concepts={pendingConcepts}
              conceptSlots={3}
              current={currentStation === "pending"}
              controls={drawnSections.has("pending") ? timelineSectionId("pending") : undefined}
              onPress={() => onStation("pending")}
            />
            <span className={LANE_GAP} />
            <TrackAction
              ref={commitRef}
              testId="atlas-git-snapshot-button"
              transition={commit}
              label={<SteadyLabel idle={commitIdle} busy={t("snapshotRunning")} isBusy={commit.busy} />}
              labelText={commitLabel}
              caption={null}
              orderText={orderText(commit)}
              inactiveText={inactiveText(commit)}
              hint={t("scopeNotice")}
              command="git commit"
              primary
              pressedRing={confirming}
              expanded={confirming}
              onPress={onCommit}
            />
            <span className={LANE_GAP} />
            <TrackStation
              station={stations.unpushed}
              word={unpushedWord}
              state={unpushedState}
              accessibleName={stationName(stations.unpushed.count, unpushedWord, unpushedState)}
              concepts={unpushedConcepts}
              conceptSlots={2}
              current={currentStation === "unpushed"}
              controls={drawnSections.has("unpushed") ? timelineSectionId("unpushed") : undefined}
              onPress={pressUnpushed}
            />
            <span className={cn(LANE_GAP, "relative self-stretch")}>
              {model.packet === "outbound" ? <TrackPacket direction="outbound" /> : null}
            </span>
            {push ? (
              <TrackAction
                ref={pushRef}
                testId="atlas-git-remote-push"
                transition={push}
                label={
                  <SteadyLabel
                    isBusy={push.busy}
                    busy={t("track.pushing")}
                    idle={
                      <>
                        {pushIdle}
                        {pushOutsideText ? (
                          // The count is the repository's; the list beside it holds this folder's.
                          <span data-testid="git-track-push-outside" className={SCOPE_CHIP}>
                            <RepositoryGlyph />
                            {pushOutsideText}
                          </span>
                        ) : null}
                      </>
                    }
                  />
                }
                labelText={push.busy || !pushOutsideText ? pushLabel : `${pushLabel} · ${pushOutsideText}`}
                caption={pushCaption}
                orderText={orderText(push)}
                inactiveText={inactiveText(push)}
                hint={pushHint}
                command={remoteState === "never-sent" ? `git push -u origin ${branch ?? ""}` : "git push"}
                onPress={() => onRemoteAction("push")}
              />
            ) : remoteState === "detached" || remoteState === "unknown" ? (
              <Tooltip
                side="bottom"
                content={remoteState === "detached" ? t("dockDetached", { commit: headShortHash ?? "HEAD" }) : t("upstreamUnknown")}
              >
                <span
                  tabIndex={0}
                  data-testid="git-track-push-fact"
                  className="relative z-[1] flex-none rounded-[var(--radius-chip)] border border-dashed border-[color:var(--color-border-soft)] bg-[color:var(--color-canvas)] px-2.5 py-1 text-label leading-label text-[color:var(--color-text-tertiary)]"
                >
                  {remoteState === "detached" ? t("track.noBranch") : t("track.noTarget")}
                </span>
              </Tooltip>
            ) : null}
            {push ? (
              <>
                <span className="w-3.5 flex-none" />
                <LaneEnd direction="out" />
              </>
            ) : (
              <span className="w-[18px] flex-none" />
            )}
          </div>
          {pull && stations.remote ? (
            <div
              data-lane="inbound"
              className={cn(LANE, "before:border-dashed before:border-[color:var(--color-indigo-line-a54)]")}
            >
              <LaneEnd direction="in" />
              <span className="w-3.5 flex-none" />
              <TrackAction
                testId="atlas-git-remote-pull"
                transition={pull}
                label={
                  <SteadyLabel
                    isBusy={pull.busy}
                    busy={t("track.pulling")}
                    idle={
                      <>
                        {pullIdle}
                        {/* Pull's reach is always shown, whatever the count: it changes the whole repository. */}
                        <span data-testid="git-track-pull-scope" className={SCOPE_CHIP}>
                          <RepositoryGlyph />
                          {t("track.pullScope")}
                        </span>
                      </>
                    }
                  />
                }
                labelText={pull.busy ? pullText : `${pullText} · ${t("track.pullScope")}`}
                caption={model.clean || !outsideFolder ? null : t("track.pullWhy")}
                captionAt="start"
                orderText={orderText(pull)}
                inactiveText={inactiveText(pull)}
                hint={pullCount ? t("remotePullHint", { behind: pullCount }) : t("remotePullUnknownHint")}
                command="git pull"
                onPress={() => onRemoteAction("pull")}
              />
              <span className={cn(LANE_GAP, "relative self-stretch")}>
                {model.packet === "inbound" ? <TrackPacket direction="inbound" /> : null}
              </span>
              <TrackStation
                station={stations.remote}
                word={t("track.commitsWord", { count: stations.remote.count ?? 0 })}
                state={t("track.remoteOnlyState")}
                accessibleName={stationName(
                  stations.remote.count,
                  t("track.commitsWord", { count: stations.remote.count ?? 0 }),
                  t("track.remoteOnlyState"),
                )}
                concepts={[]}
                conceptSlots={0}
                current={currentStation === "remote"}
                controls={drawnSections.has("remote") ? timelineSectionId("remote") : undefined}
                onPress={() => onStation("remote")}
              />
              <span className="w-[18px] flex-none" />
            </div>
          ) : null}
        </div>
        <RemotePlate
          t={t}
          fact={model.plate}
          remoteState={remoteState}
          upstream={upstream}
          ahead={ahead ?? 0}
          behind={behind ?? 0}
          checkedAgo={checkedAgo}
          stale={model.plateStale}
          checkBusy={model.plate === "checking"}
          checkInactive={model.plate === "pulling" || model.plate === "pushing" || commit.busy}
          remoteOpen={remoteOpen}
          onCheck={() => onRemoteAction("fetch")}
          onToggleConnect={() => setRemoteOpen(!remoteOpen)}
        />
      </section>
      <div className={cn("flex min-h-5 items-center gap-x-6", LEGEND_INDENT)}>
        <TrackLegend t={t} showStale={showStale} className="flex-none" />
        <div className="flex min-w-0 flex-1 flex-col items-end gap-0.5 text-right">{results}</div>
      </div>
    </div>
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

function LaneEnd({ direction }: { direction: "in" | "out" }) {
  return (
    <svg aria-hidden viewBox="0 0 10 10" className="relative z-[1] size-2.5 flex-none text-[color:var(--color-indigo-line-a90)]">
      <path d={direction === "out" ? "M1 1.5 8 5 1 8.5" : "M9 1.5 2 5 9 8.5"} fill="none" stroke="currentColor" strokeWidth={1.2} />
    </svg>
  );
}

/** A repository: the whole box, with this folder as one dashed part inside it. */
function RepositoryGlyph() {
  return (
    <svg aria-hidden width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth={1.1}>
      <rect x="0.8" y="0.8" width="10.4" height="10.4" rx="1.5" />
      <rect x="3.5" y="3.5" width="5" height="5" rx="1" strokeDasharray="1.2 1.2" />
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
