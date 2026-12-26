import { memo, useId, useMemo } from "react";

import { cn } from "@/shared/lib/cn";
import type { GitSideLine } from "@/shared/lib/git/repository/merge";
import { LINE_HEIGHT } from "@/shared/ui/changed-lines/lines-height";

/** Lines laid out as one: away from the screen the browser skips them. */
const PART = 30;

/**
 * One side of a conflict in a block of its own. A line the other side has too, but for a few words, is
 * quiet and only those words stand out; neither side is "added", so nothing here has a colour.
 */
export const SideLines = memo(function SideLines({ title, name, from, lines }: { title: string; name: string | null; from: number; lines: readonly GitSideLine[] }) {
  const id = useId();
  const parts = useMemo(() => {
    const cut: (readonly GitSideLine[])[] = [];
    for (let start = 0; start < lines.length; start += PART) cut.push(lines.slice(start, start + PART));
    return cut;
  }, [lines]);
  return (
    <section aria-labelledby={id} data-testid="git-side" className="mr-4 ml-(--git-code-gutter-narrow) @max-fold/page:ml-(--git-code-gutter) rounded-chip bg-[color:var(--color-overlay-2)] py-2">
      <h4 id={id} title={name ?? undefined} className="flex gap-2.5 px-3 pb-1.5 text-body leading-[1.25rem] font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
        <span className="shrink-0">{title}</span>
        {name === null ? null : <span className="min-w-0 truncate font-mono font-normal text-[color:var(--color-text-tertiary)]">{name}</span>}
      </h4>
      <div className="font-mono text-body leading-[var(--git-code-line-h)] [font-variant-ligatures:none] [tab-size:2]">
        {parts.map((part, at) => (
          <div key={at} style={parts.length > 1 ? { contentVisibility: "auto", containIntrinsicBlockSize: `auto ${part.length * LINE_HEIGHT}px` } : undefined}>
            {part.map((line, index) => (
              <div key={index} data-side-line={line.alike ? "alike" : "own"} className={cn("flex pr-3", line.alike ? "text-[color:var(--color-text-tertiary)]" : "text-[color:var(--color-text-primary)]")}>
                <span aria-hidden className="w-11 shrink-0 pr-3 text-right text-label leading-[inherit] text-[color:var(--color-text-tertiary)] select-none">
                  {from + at * PART + index}
                </span>
                <span className="min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere]">
                  {line.pieces.map((piece, place) =>
                    piece.marked && line.alike ? (
                      <mark key={place} className="rounded-micro bg-[color:var(--color-overlay-3)] text-[color:var(--color-text-primary)]">{piece.text}</mark>
                    ) : (
                      piece.text
                    ),
                  )}
                  {/* An empty line still holds its row, and stays a line in a copy. */}
                  {line.pieces.every((piece) => piece.text === "") ? <br /> : null}
                </span>
              </div>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
});
