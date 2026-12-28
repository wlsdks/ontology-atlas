import { useFormatter, useTranslations } from "use-intl";

import { useVisibleClock } from "@/shared/lib/render-timing/use-visible-clock";

const MINUTE_MS = 60_000;

/** "Last fetch 12 minutes ago", going on while it is on the screen, and the age alone; seconds are "just now", so it never counts. */
export function useLastFetch(atMs: number | null): { whole: string; age: string } | null {
  const t = useTranslations("atlasGit.bar");
  const format = useFormatter();
  const nowMs = useVisibleClock(MINUTE_MS / 6);
  if (atMs === null) return null;
  if (nowMs - atMs < MINUTE_MS) return { whole: t("lastFetchJustNow"), age: t("justNow") };
  const at = new Date(atMs);
  return { whole: t("lastFetch", { when: format.relativeTime(at, nowMs) }), age: format.relativeTime(at, { now: nowMs, style: "narrow" }) };
}

export function LastFetch({ atMs }: { atMs: number }) {
  return useLastFetch(atMs)?.whole ?? null;
}
