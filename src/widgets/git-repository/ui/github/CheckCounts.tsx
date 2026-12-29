import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import { useGithubAnswer } from "../../model/github/use-github";
import { CHECK_INK, CheckGlyph } from "./CheckGlyph";

/** How many branches wait for a person and how many failed, beside the place that shows them. */
export function CheckCounts() {
  const t = useTranslations("atlasGit.github.state");
  const counts = useGithubAnswer()?.place?.answer?.counts;
  const told = counts === undefined ? [] : (["waiting", "failed"] as const).filter((state) => counts[state] > 0);
  if (counts === undefined || told.length === 0) return null;
  return (
    <span data-side-beside="" data-testid="git-side-checks" className="ml-2 flex shrink-0 items-center gap-2.5 text-label tabular-nums">
      <span className="sr-only">{told.map((state) => `${counts[state]} ${t(state)}`).join(", ")}</span>
      {told.map((state) => (
        <span key={state} aria-hidden className={cn("flex items-center gap-1", CHECK_INK[state])}><CheckGlyph state={state} size={ICON_SIZE.sm} />{counts[state]}</span>
      ))}
    </span>
  );
}
