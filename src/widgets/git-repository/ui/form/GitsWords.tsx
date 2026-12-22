import { useRef } from "react";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { scrollEdgeMask, useScrollEdges } from "@/shared/lib/overlays/use-scroll-edges";

/** The last lines Git or a hook wrote before it refused. `isInPane`: the ground under it is the panel's own. */
export function GitsWords({ lines, isInPane = false }: { lines: readonly string[]; isInPane?: boolean }) {
  const t = useTranslations("atlasGit");
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const edges = useScrollEdges(scrollRef);
  if (lines.length === 0) return null;
  return (
    <div className={cn("mt-2 overflow-hidden rounded-chip focus-within:has-focus-visible:ring-2 focus-within:has-focus-visible:ring-[color:var(--color-indigo-focus-ring)] focus-within:has-focus-visible:ring-inset", isInPane ? "bg-[color:var(--color-overlay-2)]" : "bg-[color:var(--color-panel)]")}>
      <div
        ref={scrollRef}
        role="region"
        tabIndex={0}
        aria-label={t("commitRefused.output")}
        data-testid="git-words"
        // The heights are a whole number of lines under the room at the top, so no line is cut in half.
        className="max-h-68 overflow-y-auto overscroll-contain px-4 py-3 font-mono text-label leading-body break-words whitespace-pre-wrap text-[color:var(--color-text-secondary)] outline-hidden [@media(max-height:759px)]:max-h-38"
        style={scrollEdgeMask(edges)}
      >
        <div>{lines.join("\n")}</div>
      </div>
    </div>
  );
}
