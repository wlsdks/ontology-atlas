import { forwardRef, type KeyboardEvent } from "react";
import { useTranslations } from "use-intl";
import { cn } from "@/shared/lib/cn";
import type { Box } from "../../model/composition-layout";
import { useRemScale } from "./use-composition-frame";

/** The fold's rem-sized parts, in px at a 16px root: padding plus border, the words, a name line. */
const FOLD_PAD_Y_PX = 8;
const FOLD_COUNT_LINE_PX = 22;
const FOLD_NAME_LINE_PX = 16;

/**
 * What the map could not draw at its size: one chip at a domain's foot saying how many more concepts a domain holds, or
 * one column of domains, naming as many as its height has lines for. Pressing it seats the list of
 * what it holds beside the map.
 */
export const FoldedSlot = forwardRef<
  HTMLButtonElement,
  {
    variant: "concepts" | "domains";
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
  const words = variant === "concepts" ? t("foldedConcepts", { count }) : t("foldedDomains", { count });
  const remScale = useRemScale();
  const nameLines = Math.max(0, Math.floor((box.height - 2 * FOLD_PAD_Y_PX * remScale - FOLD_COUNT_LINE_PX * remScale) / (FOLD_NAME_LINE_PX * remScale)));
  return (
    <button
      ref={ref}
      type="button"
      tabIndex={tabIndex}
      data-testid={variant === "concepts" ? "project-detail-fold-cell" : "project-detail-fold-domains"}
      data-selected={selected ? "true" : undefined}
      aria-label={words}
      aria-pressed={selected}
      title={words}
      onClick={onSelect}
      onKeyDown={onKeyDown}
      onFocus={onFocus}
      style={{ left: box.x - origin.x, top: box.y - origin.y, width: box.width, height: box.height }}
      className={cn(
        "@container absolute scroll-my-4 flex flex-col gap-0.5 overflow-hidden border px-2.5 text-left",
        nameLines > 0 ? "justify-start py-[0.4375rem]" : "justify-center",
        variant === "concepts" ? "rounded-micro" : "rounded-card",
        "transition-[opacity,background-color,border-color] duration-[var(--motion-base)]",
        "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]",
        selected
          ? "border-[color:var(--map-edge-selected)] bg-[color:var(--color-overlay-2)]"
          : "border-transparent bg-[color:var(--color-overlay-1)] hover:bg-[color:var(--color-overlay-2)]",
        dimmed && "opacity-[.42]",
      )}
    >
      <span aria-hidden className="truncate text-body leading-body tabular-nums text-[color:var(--color-text-secondary)]">
        <span className="@max-[7rem]:hidden">{words}</span>
        <span className="@min-[7rem]:hidden">{t("foldedConceptsShort", { count })}</span>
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
