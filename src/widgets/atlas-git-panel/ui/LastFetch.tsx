import { useFormatter, useTranslations } from "use-intl";

import { useVisibleClock } from "@/shared/lib/render-timing/use-visible-clock";

const MINUTE_MS = 60_000;

/** "Last fetch 12 minutes ago", going on while it is on the screen; seconds are "just now", so it never counts. */
export function useLastFetch(atMs: number | null): string | null {
  const t = useTranslations("atlasGit.bar");
  const format = useFormatter();
  const nowMs = useVisibleClock(MINUTE_MS / 6);
  if (atMs === null) return null;
  if (nowMs - atMs < MINUTE_MS) return t("lastFetchJustNow");
  return t("lastFetch", { when: format.relativeTime(new Date(atMs), nowMs) });
}

export function LastFetch({ atMs }: { atMs: number }) {
  return useLastFetch(atMs);
}
