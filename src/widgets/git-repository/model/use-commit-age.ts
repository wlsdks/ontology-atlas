import { useFormatter, useTranslations } from "use-intl";

import { useVisibleClock } from "@/shared/lib/render-timing/use-visible-clock";

const MINUTE_MS = 60_000;

/** How long ago a commit was made, in the words of every list of branches. It moves once a minute. */
export function useCommitAge(): (isoTime: string) => string {
  const t = useTranslations("atlasGit.bar");
  const format = useFormatter();
  const nowMs = useVisibleClock(MINUTE_MS);
  return (isoTime) => {
    const atMs = Date.parse(isoTime);
    return nowMs - atMs < MINUTE_MS ? t("justNow") : format.relativeTime(atMs, { now: nowMs, style: "narrow" });
  };
}
