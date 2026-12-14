import type { ReactNode } from "react";
import type { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { controlClass } from "@/shared/ui/control-class";
import type { LibraryIndexSegment } from "@/shared/lib/preferences/library-preferences";
import { OTHER_PLACE_MATCHES_TEST_ID } from "../../model/index-column/index-home-row";

/** `answer`: the note stands alone where the first match would, so it reads as the column's answer, not a caption under a list. */
export function ListNote({ testId, answer = false, children }: { testId: string; answer?: boolean; children: ReactNode }) {
  return (
    <p
      data-testid={testId}
      className={cn(
        "leading-body [word-break:keep-all]",
        answer
          ? "px-4 pt-2 text-label text-[color:var(--color-text-tertiary)]"
          : "px-3 pt-1 text-caption text-[color:var(--color-text-quaternary)]",
      )}
    >
      {children}
    </p>
  );
}

/** A search whose matches all sit in the other list names where they are and switches there. */
export function OtherSegmentLink({
  count,
  segment,
  onSwitch,
  t,
}: {
  count: number;
  segment: LibraryIndexSegment;
  onSwitch: (segment: LibraryIndexSegment) => void;
  t: ReturnType<typeof useTranslations<"library">>;
}) {
  return (
    <>
      {t("search.noneHere")}{" "}
      <button
        type="button"
        data-testid={OTHER_PLACE_MATCHES_TEST_ID}
        onClick={() => onSwitch(segment)}
        // Accent, not muted: in a quaternary caption a muted link reads as more caption, and this is the one way out of the dead end.
        className={controlClass({ shape: "link", size: "sm", tone: "accent", hoverInk: "strong", className: "atlas-touch-floor" })}
      >
        {t(segment === "wiki" ? "search.showPages" : "search.showSources", { count })}
      </button>
    </>
  );
}
