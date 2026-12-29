import type { useTranslations } from "use-intl";

import type { AutoPullNow, AutoPullState, AutoPullStopped, UnfinishedAct } from "@/shared/lib/git/auto-pull";
import { folderNameOf } from "@/widgets/git-repository";

import { STOPPED } from "./BandWords";

type T = ReturnType<typeof useTranslations<"atlasGit">>;

/** How it stands at a look: nothing said, done, held back until something ends, or not without the person. */
export type AutoPullTone = "off" | "checks" | "done" | "waits" | "needs-person";

export interface AutoPullWords {
  tone: AutoPullTone;
  /** Over the name in the bar. */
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

function whyStopped(t: T, because: AutoPullStopped, branch: string): string {
  switch (because.kind) {
    case "open-twice":
      return t("autoPull.stopped.openTwice", { branch, folders: because.folders.map(folderNameOf).join(", ") });
    case "folder-gone":
      return t("autoPull.stopped.folderGone", { branch, folder: folderNameOf(because.folder) });
    case "not-recorded":
      return t("autoPull.stopped.notRecorded");
    case "git-refused":
      return because.said === null ? t("autoPull.stopped.gitRefusedBare") : t("autoPull.stopped.gitRefused", { said: because.said });
    case "repository-settings":
      return t("autoPull.stopped.repositorySettings");
    case "writes-over-branches":
      return t("autoPull.stopped.writesOverBranches");
    case "unread":
      return t("autoPull.stopped.unread");
  }
}

/** What the bar and its panel say of one state. */
export function autoPullWords(t: T, { branch: named, state }: Pick<AutoPullNow, "branch" | "state">, times: Times): AutoPullWords {
  const branch = named ?? "main";
  const upToDate = (askedAt: string | null) => ({
    title: t("autoPull.panel.current.title", { branch }),
    body: askedAt === null ? null : t("autoPull.panel.current.body", { time: times.whole(askedAt) }),
  });
  const wordsOf = (of: AutoPullState): AutoPullWords => {
    switch (of.kind) {
      case "off":
        return { tone: "off", value: t("autoPull.value.off"), title: t("autoPull.panel.off.title"), body: t("autoPull.panel.off.body", { branch }) };
      case "checking": {
        const value = t("autoPull.value.checking");
        return { ...(of.before === null ? { title: value, body: null } : wordsOf(of.before)), tone: "checks", value };
      }
      case "current":
        return { tone: "done", value: t("autoPull.value.current"), ...upToDate(of.askedAt) };
      case "brought":
        return { tone: "done", value: t("autoPull.value.brought", { time: times.short(of.at), count: of.commits }), ...upToDate(of.askedAt) };
      case "files":
        return { tone: "waits", value: t("autoPull.value.files", { count: of.files }), title: t("autoPull.panel.files.title", { count: of.files }), body: t("autoPull.panel.files.body", { commits: of.commits }) };
      case "agent":
        return { tone: "waits", value: t("autoPull.value.agent"), title: t("autoPull.panel.agent.title"), body: t("autoPull.panel.agent.body", { commits: of.commits }) };
      case "unfinished": {
        const act = actWord(t, of.act);
        return { tone: "waits", value: t("autoPull.value.unfinished", { act }), title: t("autoPull.panel.unfinished.title", { act }), body: t("autoPull.panel.unfinished.body", { commits: of.commits }) };
      }
      case "unsent":
        return { tone: "waits", value: t("autoPull.value.unsent", { count: of.own }), title: t("autoPull.panel.unsent.title", { branch, count: of.own }), body: t("autoPull.panel.unsent.body") };
      case "in-way":
        return of.file === null
          ? { tone: "waits", value: t("autoPull.value.unforeseen"), title: t("autoPull.panel.inWayUnknown.title"), body: t("autoPull.panel.inWayUnknown.body") }
          : { tone: "waits", value: t("autoPull.value.inWay"), title: t("autoPull.panel.inWay.title", { name: folderNameOf(of.file) }), body: t("autoPull.panel.inWay.body") };
      case "moment":
        return { tone: "waits", value: t("autoPull.value.moment"), title: t("autoPull.panel.moment.title", { branch }), body: t("autoPull.panel.moment.body") };
      case "no-answer":
        return { tone: "waits", value: t("autoPull.value.noAnswer"), title: t("autoPull.panel.noAnswer.title", { time: times.whole(of.sinceAt) }), body: t("autoPull.panel.noAnswer.body") };
      case "sign-in":
        return { tone: "needs-person", value: t("autoPull.value.signIn"), title: t("autoPull.panel.signIn.title"), body: t("autoPull.panel.signIn.body", { time: times.whole(of.sinceAt) }) };
      case "stopped":
        return { tone: "needs-person", value: t("autoPull.value.stopped"), title: t("autoPull.panel.stopped.title"), body: whyStopped(t, of.because, branch) };
      case "no-origin":
        return { tone: "off", value: t("autoPull.value.noOrigin"), title: t("autoPull.panel.noOrigin.title"), body: t("autoPull.panel.noOrigin.body") };
      case "no-branch":
        return { tone: "off", value: t("autoPull.value.noBranch", { branch }), title: t("autoPull.panel.noBranch.title", { branch }), body: t("autoPull.panel.noBranch.body", { branch }) };
    }
  };
  return wordsOf(state);
}

/** No answer came, so nothing is said of how it stands. */
export const unreadWords = (t: T): AutoPullWords => ({ tone: "needs-person", value: t("autoPull.value.unread"), title: t("autoPull.panel.unread.title"), body: t("autoPull.panel.unread.body") });
