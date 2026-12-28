import { useCallback } from "react";
import { useFormatter, useTranslations } from "use-intl";

import { calendarDaysBetween } from "@/shared/lib/locale-text/calendar-days";
import type { CommitsHeading } from "../../lib/list-items";

/** What the history calls the day of a commit. */
export function useDayWords(): (isoTime: string, now?: Date) => CommitsHeading {
  const t = useTranslations("atlasGit");
  const format = useFormatter();
  return useCallback(
    (isoTime, now = new Date()) => {
      const day = new Date(isoTime);
      const date = format.dateTime(day, { month: "long", day: "numeric", ...(day.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) });
      const apart = calendarDaysBetween(day.getTime(), now.getTime());
      if (apart === 0) return { text: t("history.today"), beside: date };
      if (apart === 1) return { text: t("history.yesterday"), beside: date };
      return { text: date, beside: format.dateTime(day, { weekday: "long" }) };
    },
    [t, format],
  );
}
