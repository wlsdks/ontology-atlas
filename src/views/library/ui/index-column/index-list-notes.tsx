import type { ReactNode } from "react";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { Chip } from "@/shared/ui";
import { controlClass } from "@/shared/ui/control-class";
import { unsearchedText, type TextSearch } from "@/shared/lib/vault-folder/vault-index/text-search";
import type { LibraryIndexSegment } from "@/shared/lib/preferences/library-preferences";
import type { SourceSearchState } from "../../lib/sources/use-source-search";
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
        className={controlClass({ shape: "link", size: "sm", tone: "accent", hoverInk: "strong" })}
      >
        {t(segment === "wiki" ? "search.showPages" : "search.showSources", { count })}
      </button>
    </>
  );
}

/**
 * The line under a search that lists nothing in either half. It says nothing matches only once the
 * pages' text and the sources were searched; until then, and after a refusal, it says what was not. The
 * list is matched as one phrase, so the same words are offered to the search that reads each document.
 */
export function EmptySearchNote({
  needle,
  text,
  sources,
  unreadSources,
  answer = false,
  onAgain,
  onAskInside,
  t,
}: {
  needle: string;
  text: TextSearch;
  sources: SourceSearchState["phase"];
  /** Sources a search that answered could not read; the line under the field counts them. */
  unreadSources: number;
  answer?: boolean;
  onAgain: () => void;
  onAskInside: () => void;
  t: ReturnType<typeof useTranslations<"library">>;
}) {
  const tReach = useTranslations("searchWidgets.reach");
  if (text.kind === "asking" || sources === "reading") return null;
  const unsearched = unsearchedText(text);
  const askInside = (
    <Chip data-testid="library-search-inside" onClick={onAskInside} tone="secondary" hoverInk="strong" className={answer ? "ml-4" : "ml-3"}>
      {t("search.inside")}
    </Chip>
  );
  if (unsearched === null && sources !== "refused") {
    return (
      <div className="flex flex-col items-start gap-1.5">
        <ListNote answer={answer} testId="library-search-nothing-note">{t(unreadSources > 0 ? "search.nothingInRead" : "search.nothing", { needle })}</ListNote>
        {askInside}
      </div>
    );
  }
  return (
    <div className="flex flex-col items-start gap-1.5">
      <ListNote answer={answer} testId="library-search-unsearched-note">
        {t("search.nothingByName", { needle })}
        {unsearched ? ` ${tReach(unsearched)}` : null}
      </ListNote>
      {text.kind === "refused" || sources === "refused" ? (
        <Chip data-testid="library-search-again" onClick={onAgain} tone="muted" className={answer ? "ml-4" : "ml-3"}>
          {tReach("again")}
        </Chip>
      ) : null}
      {askInside}
    </div>
  );
}
