import type { ReactNode } from "react";
import { useTranslations } from "use-intl";

const MARKS = { start: "<<<<<<<", middle: "=======", end: ">>>>>>>" };

/** Under the heading of a text in conflict: what to do in the editor. A saved file turns by itself. */
export function HowToResolve() {
  const t = useTranslations("atlasGit");
  return (
    <div data-testid="git-how-to-resolve" className="pr-(--git-edge) pb-3 pl-(--name-edge)">
      <p className="max-w-(--git-measure) text-body text-[color:var(--color-text-secondary)]">
        {t.rich("merge.howToResolve", { ...MARKS, code: (mark: ReactNode) => <span className="font-mono whitespace-nowrap">{mark}</span> })}
      </p>
    </div>
  );
}
