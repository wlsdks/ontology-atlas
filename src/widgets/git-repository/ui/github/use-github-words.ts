import { useFormatter, useTranslations } from "use-intl";

import type { CheckState } from "@/shared/contract/git-history";
import { elapsedParts } from "@/shared/lib/agent-activity/elapsed";
import { calendarDaysBetween } from "@/shared/lib/locale-text/calendar-days";
import { useVisibleClock } from "@/shared/lib/render-timing/use-visible-clock";

import { useGithubAnswer } from "../../model/github/use-github";

const MINUTE_MS = 60_000;

/** A moment of today by its time alone, and any other with its day. */
export function useMoment(): (moment: string) => string {
  const t = useTranslations("atlasGit.history");
  const format = useFormatter();
  const nowMs = useVisibleClock(MINUTE_MS);
  return (moment) => {
    const at = new Date(moment);
    const time = format.dateTime(at, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    const apart = calendarDaysBetween(at.getTime(), nowMs);
    if (apart === 0) return time;
    return `${apart === 1 ? t("yesterday") : format.dateTime(at, { month: "short", day: "numeric" })} ${time}`;
  };
}

/** A length in its two weightiest units; `isWhole` leaves the seconds out. */
export function useLength(): (lengthMs: number, isWhole?: boolean) => string {
  const format = useFormatter();
  return (lengthMs, isWhole = false) => {
    const { hours, minutes, seconds } = elapsedParts(lengthMs);
    const say = (value: number, unit: "hour" | "minute" | "second") => format.number(value, { style: "unit", unit, unitDisplay: "narrow" });
    if (hours > 0) return `${say(hours, "hour")} ${say(minutes, "minute")}`;
    if (minutes > 0 && isWhole) return say(minutes, "minute");
    return minutes > 0 ? `${say(minutes, "minute")} ${say(seconds, "second")}` : say(seconds, "second");
  };
}

/** The word of a state; one Atlas does not know is said in GitHub's own. */
export function useStateWord(): (state: CheckState, githubWord: string | null) => string {
  const t = useTranslations("atlasGit.github");
  return (state, githubWord) => {
    if (state === "unknown") return t("line.notKnown");
    return state === "unrecognized" ? (githubWord ?? t("line.noRun")) : t(`state.${state}`);
  };
}

/** What GitHub still answers this hour, while that is known. */
export function useQuestionsLeft(): { left: number; time: string } | null {
  const limit = useGithubAnswer()?.limit ?? null;
  const nowMs = useVisibleClock(MINUTE_MS);
  const momentOf = useMoment();
  return limit?.resetsAt != null && Date.parse(limit.resetsAt) > nowMs ? { left: limit.left, time: momentOf(limit.resetsAt) } : null;
}

/** The hint of every press that sends one request. */
export function useCost(): string {
  const t = useTranslations("atlasGit.github");
  const left = useQuestionsLeft();
  return left === null ? t("costOne") : `${t("costOne")} ${t("costLeft", left)}`;
}
