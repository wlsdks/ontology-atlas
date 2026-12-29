import type { useTranslations } from "use-intl";

import type { AutoPullNow, AutoPullState, AutoPullStopped, MainPlace, UnfinishedAct } from "@/shared/lib/git/auto-pull";
import { folderNameOf } from "@/widgets/git-repository";

import { STOPPED } from "./BandWords";

type T = ReturnType<typeof useTranslations<"atlasGit">>;

/** How it stands at a look: nothing said, done, held back until something ends, or not without the person. */
export type AutoPullTone = "off" | "checks" | "done" | "waits" | "needs-person";

export interface AutoPullWords {
  tone: AutoPullTone;
  /** Under its mark in the bar; empty while it is off. */
  value: string;
  title: string;
  /** What ends it, or what the person can do. */
  body: string | null;
}

interface Times {
  /** Beside a count: a clock time, "yesterday" or a date. */
  short: (at: string) => string;
  /** In a sentence. */
  whole: (at: string) => string;
}

const actWord = (t: T, act: UnfinishedAct) => (act === "merge" ? t("autoPull.merge") : t(`stopped.operation.${STOPPED[act]}`));

const FILES_NAMED = 2;

/** "a, b and 3 more", each without its folders. */
function filesOf(t: T, files: readonly string[]): string {
  const names = files.slice(0, FILES_NAMED).map(folderNameOf).join(", ");
  return files.length > FILES_NAMED ? t("autoPull.stopped.filesMore", { names, count: files.length - FILES_NAMED }) : names;
}

/** The presses beside the panel act on the open folder, so a way out says where it is one for the branch. */
function tryPull(t: T, branch: string, place: MainPlace | null): string {
  switch (place?.kind) {
    case "elsewhere":
      return t("autoPull.tryPull.there", { folder: folderNameOf(place.folder) });
    case "nowhere":
      return t("autoPull.tryPull.nowhere", { branch });
    default:
      return t("autoPull.tryPull.here");
  }
}

function whyStopped(t: T, because: AutoPullStopped, branch: string, place: MainPlace | null): string {
  const pull = tryPull(t, branch, place);
  switch (because.kind) {
    case "open-twice":
      return t("autoPull.stopped.openTwice", { branch, folders: because.folders.map(folderNameOf).join(", ") });
    case "folder-gone":
      return t("autoPull.stopped.folderGone", { branch, folder: folderNameOf(because.folder) });
    case "other-case":
      return t("autoPull.stopped.otherCase", { branch, other: because.branch, folder: folderNameOf(because.folder) });
    case "not-recorded":
      return t("autoPull.stopped.notRecorded");
    case "git-refused":
      return because.said === null ? t("autoPull.stopped.gitRefusedBare", { pull }) : t("autoPull.stopped.gitRefused", { said: because.said, pull });
    case "half-written": {
      const named = { files: filesOf(t, because.files), count: because.files.length };
      return place?.kind === "elsewhere" ? t("autoPull.stopped.halfWrittenThere", { ...named, folder: folderNameOf(place.folder) }) : t("autoPull.stopped.halfWritten", named);
    }
    case "lock-left":
      return t("autoPull.stopped.lockLeft", { file: because.file });
    case "repository-settings":
      return t("autoPull.stopped.repositorySettings");
    case "cannot-ask":
      return t("autoPull.stopped.cannotAsk");
    case "origin-refused":
      return because.said === null ? t("autoPull.stopped.originRefusedBare") : t("autoPull.stopped.originRefused", { said: because.said });
    case "too-slow":
      return t("autoPull.stopped.tooSlow");
    case "other-address":
      return t("autoPull.stopped.otherAddress");
    case "other-branch":
      return t("autoPull.stopped.otherBranch", { other: because.branch });
    case "branch-gone":
      return t("autoPull.stopped.branchGone", { branch });
    case "writes-over-branches":
      return t("autoPull.stopped.writesOverBranches");
    case "unread":
      return t("autoPull.stopped.unread", { pull });
  }
}

/** What Git wrote as it stopped halfway stands apart from what the person can do. */
const gitSaid = (t: T, state: AutoPullState) => (state.kind === "stopped" && state.because.kind === "half-written" && state.because.said !== null ? t("autoPull.stopped.gitSaid", { said: state.because.said }) : null);

/** Whether asking origin again is what ends it, whatever branch is open. */
export function endsByAsking(state: AutoPullState): boolean {
  return state.kind === "sign-in" || state.kind === "no-answer" || (state.kind === "stopped" && (state.because.kind === "origin-refused" || state.because.kind === "too-slow"));
}

/** What the bar and its panel say of one state. */
export function autoPullWords(t: T, { branch: named, state, place, askedAt }: Pick<AutoPullNow, "branch" | "state" | "place" | "askedAt">, times: Times): AutoPullWords {
  const branch = named ?? "main";
  const folder = place?.kind === "elsewhere" ? folderNameOf(place.folder) : null;
  const upToDate = {
    title: t("autoPull.panel.current.title", { branch }),
    body: askedAt === null ? null : t("autoPull.panel.current.body", { time: times.whole(askedAt) }),
  };
  const wordsOf = (of: AutoPullState): AutoPullWords => {
    switch (of.kind) {
      case "off":
        return { tone: "off", value: "", title: t("autoPull.panel.off.title"), body: t("autoPull.panel.off.body", { branch }) };
      case "checking": {
        const value = t("autoPull.value.checking");
        // A check can also be one that has not reached origin yet, so the panel does not say "up to date" beside it.
        const { before } = of;
        const isAllHere = before === null || before.kind === "current" || before.kind === "brought";
        return { ...(isAllHere ? { title: value, body: upToDate.body } : wordsOf(before)), tone: "checks", value };
      }
      case "current":
        return { tone: "done", value: t("autoPull.value.current"), ...upToDate };
      case "brought":
        return { tone: "done", value: t("autoPull.value.brought", { time: times.short(of.at), count: of.commits }), ...upToDate };
      case "files": {
        const value = t("autoPull.value.files", { count: of.files });
        return folder === null
          ? { tone: "waits", value, title: t("autoPull.panel.files.title", { count: of.files }), body: t("autoPull.panel.files.body", { commits: of.commits }) }
          : { tone: "waits", value, title: t("autoPull.panel.files.titleThere", { count: of.files, folder }), body: t("autoPull.panel.files.bodyThere", { commits: of.commits }) };
      }
      case "agent":
        return of.isWaiting
          ? { tone: "waits", value: t("autoPull.value.agentAsks"), title: t("autoPull.panel.agentAsks.title"), body: t("autoPull.panel.agentAsks.body", { commits: of.commits }) }
          : { tone: "waits", value: t("autoPull.value.agent"), title: t("autoPull.panel.agent.title"), body: t("autoPull.panel.agent.body", { commits: of.commits }) };
      case "unfinished": {
        const act = actWord(t, of.act);
        const value = t("autoPull.value.unfinished", { act });
        return folder === null
          ? { tone: "waits", value, title: t("autoPull.panel.unfinished.title", { act }), body: t("autoPull.panel.unfinished.body") }
          : { tone: "waits", value, title: t("autoPull.panel.unfinished.titleThere", { act, folder }), body: t("autoPull.panel.unfinished.bodyThere") };
      }
      case "unsent":
        return {
          tone: "waits",
          value: t("autoPull.value.unsent", { count: of.own }),
          title: t("autoPull.panel.unsent.title", { branch, count: of.own }),
          body: folder !== null ? t("autoPull.panel.unsent.bodyThere", { folder }) : place?.kind === "nowhere" ? t("autoPull.panel.unsent.bodyNowhere", { branch }) : t("autoPull.panel.unsent.body"),
        };
      case "in-way": {
        if (of.file === null) return { tone: "waits", value: t("autoPull.value.unforeseen"), title: t("autoPull.panel.inWayUnknown.title"), body: t("autoPull.panel.inWayUnknown.body", { pull: tryPull(t, branch, place) }) };
        const name = folderNameOf(of.file);
        return { tone: "waits", value: t("autoPull.value.inWay"), title: folder === null ? t("autoPull.panel.inWay.title", { name }) : t("autoPull.panel.inWay.titleThere", { name, folder }), body: t("autoPull.panel.inWay.body") };
      }
      case "moment":
        return { tone: "waits", value: t("autoPull.value.moment"), title: t("autoPull.panel.moment.title", { branch }), body: t("autoPull.panel.moment.body") };
      case "no-answer":
        return { tone: "waits", value: t("autoPull.value.noAnswer"), title: t("autoPull.panel.noAnswer.title", { time: times.whole(of.sinceAt) }), body: t("autoPull.panel.noAnswer.body") };
      case "sign-in":
        return { tone: "needs-person", value: t("autoPull.value.signIn"), title: t("autoPull.panel.signIn.title"), body: t("autoPull.panel.signIn.body", { time: times.whole(of.sinceAt) }) };
      case "stopped": {
        const words = { title: t("autoPull.panel.stopped.title"), body: [whyStopped(t, of.because, branch, place), gitSaid(t, of)].filter(Boolean).join("\n") };
        // The repository was set up this way: nothing failed, and a Fetch in a terminal still brings commits in.
        return of.because.kind === "cannot-ask" ? { tone: "waits", value: t("autoPull.value.cannotAsk"), ...words, title: t("autoPull.panel.cannotAsk.title") } : { tone: "needs-person", value: t("autoPull.value.stopped"), ...words };
      }
      case "no-origin":
        return { tone: "off", value: t("autoPull.value.noOrigin"), title: t("autoPull.panel.noOrigin.title"), body: t("autoPull.panel.noOrigin.body") };
      case "no-branch":
        return { tone: "off", value: t("autoPull.value.noBranch", { branch }), title: t("autoPull.panel.noBranch.title", { branch }), body: t("autoPull.panel.noBranch.body", { branch }) };
      case "no-origin-branch":
        return { tone: "off", value: t("autoPull.value.noOriginBranch", { branch }), title: t("autoPull.panel.noOriginBranch.title", { branch }), body: t("autoPull.panel.noOriginBranch.body") };
      case "not-following":
        return { tone: "off", value: t("autoPull.value.notFollowing"), title: t("autoPull.panel.notFollowing.title", { branch }), body: t("autoPull.panel.notFollowing.body", { branch }) };
    }
  };
  return wordsOf(state);
}

/** No answer came, so nothing is said of how it stands. */
export const unreadWords = (t: T): AutoPullWords => ({ tone: "needs-person", value: t("autoPull.value.unread"), title: t("autoPull.panel.unread.title"), body: t("autoPull.panel.unread.body") });
