import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import { useGithubAnswer } from "../../model/github/use-github";
import { CHECK_INK, CheckGlyph } from "./CheckGlyph";

/** How many branches wait for a person and how many failed, each only where there are any, and the same in words. */
export function useCheckCounts() {
  const t = useTranslations("atlasGit.github.state");
  const counts = useGithubAnswer()?.place?.answer?.counts;
  const told = (["waiting", "failed"] as const).flatMap((state) => (counts && counts[state] > 0 ? [{ state, count: counts[state] }] : []));
  return { told, words: told.map(({ state, count }) => `${count} ${t(state)}`).join(", ") };
}

/** These counts beside the place that shows them. */
export function CheckCounts({ className }: { className?: string }) {
  const { told, words } = useCheckCounts();
  if (told.length === 0) return null;
  return (
    <span data-side-beside="" data-testid="git-side-checks" className={cn("ml-2 flex shrink-0 items-center gap-2.5 text-label tabular-nums", className)}>
      <span className="sr-only">{words}</span>
      {told.map(({ state, count }) => (
        <span key={state} aria-hidden className={cn("flex items-center gap-1", CHECK_INK[state])}><CheckGlyph state={state} size={ICON_SIZE.sm} />{count}</span>
      ))}
    </span>
  );
}
