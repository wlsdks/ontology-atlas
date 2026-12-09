import { forwardRef, type KeyboardEvent } from "react";
import { useTranslations } from "use-intl";
import { cn } from "@/shared/lib/cn";
import type { Box } from "@/shared/lib/treemap/binary-treemap";
import { useRemScale } from "./use-composition-frame";

/** The fold's rem-sized parts, in px at a 16px root: padding plus border, the "+N" line, a name line. */
const FOLD_PAD_Y_PX = 8;
const FOLD_COUNT_LINE_PX = 22;
const FOLD_NAME_LINE_PX = 16;

/**
 * What the map could not draw at its size, as one "+N" cell or "+N domains" block whose area is the
 * concepts it holds, naming as many of them as its height has lines for. Pressing it seats the list
 * of what it holds beside the map.
 */
export const FoldedSlot = forwardRef<
  HTMLButtonElement,
  {
    variant: "cells" | "domains";
    count: number;
    /** What it holds, largest first. */
    names: readonly string[];
    box: Box;
    origin: { x: number; y: number };
    selected: boolean;
    dimmed: boolean;
    tabIndex: number;
    onSelect: () => void;
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
    onFocus: () => void;
  }
>(function FoldedSlot({ variant, count, names, box, origin, selected, dimmed, tabIndex, onSelect, onKeyDown, onFocus }, ref) {
  const t = useTranslations("projectPages.detail");
  const words = variant === "cells" ? t("foldedCapabilities", { count }) : t("foldedDomains", { count });
  const remScale = useRemScale();
  const nameLines = Math.max(0, Math.floor((box.height - 2 * FOLD_PAD_Y_PX * remScale - FOLD_COUNT_LINE_PX * remScale) / (FOLD_NAME_LINE_PX * remScale)));
  return (
    <button
      ref={ref}
      type="button"
      tabIndex={tabIndex}
      data-testid={variant === "cells" ? "project-detail-fold-cell" : "project-detail-fold-domains"}
      data-selected={selected ? "true" : undefined}
      aria-label={words}
      aria-pressed={selected}
      title={words}
      onClick={onSelect}
      onKeyDown={onKeyDown}
      onFocus={onFocus}
      style={{ left: box.x - origin.x, top: box.y - origin.y, width: box.width, height: box.height }}
      className={cn(
        "absolute flex flex-col items-start justify-start gap-0.5 overflow-hidden border border-dashed px-2 py-[0.4375rem] text-left",
        variant === "cells" ? "rounded-chip" : "rounded-card bg-[color:var(--color-panel)]",
        "transition-[opacity,background-color,border-color] duration-[var(--motion-base)]",
        "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]",
        selected
          ? "border-[color:var(--map-edge-selected)] bg-[color:var(--color-overlay-2)]"
          : "border-[color:var(--color-border-strong)] hover:bg-[color:var(--color-overlay-2)]",
        dimmed && "opacity-[.42]",
      )}
    >
      <span aria-hidden className="font-mono text-body leading-body tabular-nums text-[color:var(--color-text-secondary)]">
        {t("plusCount", { count })}
      </span>
      {nameLines > 0 ? (
        <span aria-hidden className="flex w-full min-w-0 flex-col text-label leading-label text-[color:var(--color-text-tertiary)]">
          {names.slice(0, nameLines).map((name, index) => (
            <span key={`${index}-${name}`} className="truncate">
              {name}
            </span>
          ))}
        </span>
      ) : null}
    </button>
  );
});
