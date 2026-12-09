import { forwardRef, useId, type ReactNode } from "react";
import { cn } from "@/shared/lib/cn";
import { Button } from "@/shared/ui";
import { Tooltip } from "@/shared/ui/hints/tooltip";
import type { Transition } from "../../model/track-model";

/**
 * One press on the lane, where its transition happens: the label says what moves, the caption
 * under it what that does, an order badge which press comes first. An inactive press stays in
 * place and focusable (`aria-disabled`), and says why; the git verb sits in its tooltip.
 */
export const TrackAction = forwardRef<
  HTMLButtonElement,
  {
    testId: string;
    transition: Transition;
    label: ReactNode;
    /** The label as words, for the accessible name; the drawn label may carry a scope chip. */
    labelText: string;
    caption: string | null;
    /** Caption anchored at the action's start rather than centred under it (the inbound lane). */
    captionAt?: "center" | "start";
    orderText: string | null;
    inactiveText: string | null;
    hint: string;
    command: string;
    primary?: boolean;
    pressedRing?: boolean;
    expanded?: boolean;
    onPress: () => void;
  }
>(function TrackAction(
  {
    testId,
    transition,
    label,
    labelText,
    caption,
    captionAt = "center",
    orderText,
    inactiveText,
    hint,
    command,
    primary = false,
    pressedRing = false,
    expanded,
    onPress,
  },
  ref,
) {
  const whyId = useId();
  const accessibleName = [labelText, caption, orderText].filter(Boolean).join(", ");
  return (
    // The canvas fill cuts the lane line behind a see-through outline button.
    <span className="relative z-[1] flex flex-none flex-col items-center rounded-[var(--radius-chip)] bg-[color:var(--color-canvas)]">
      <Tooltip
        side="bottom"
        // The hint holds nothing to press; taking the pointer would swallow clicks on the lane below.
        panelClassName="pointer-events-none"
        content={
          <span className="flex flex-col gap-0.5" data-testid={`${testId}-hint`}>
            <span>{hint}</span>
            <span className="font-mono text-[color:var(--color-text-tertiary)]">{command}</span>
          </span>
        }
      >
        <Button
          ref={ref}
          variant={primary ? "primary" : "outline"}
          size="sm"
          data-testid={testId}
          data-order={transition.order ?? undefined}
          aria-label={accessibleName}
          aria-disabled={transition.inactive ? "true" : undefined}
          aria-busy={transition.busy ? "true" : undefined}
          aria-describedby={transition.inactive && inactiveText ? whyId : undefined}
          aria-expanded={expanded}
          onClick={() => {
            if (!transition.inactive && !transition.busy) onPress();
          }}
          className={cn(
            "relative atlas-touch-floor gap-1.5",
            transition.inactive &&
              (primary
                ? // An inactive Commit is a statement ("all committed"), so it reads as text, not a pill.
                  "cursor-default border-transparent bg-transparent text-[color:var(--color-text-tertiary)] shadow-none hover:border-transparent hover:bg-transparent"
                : "cursor-default border-[color:var(--color-border-soft)] bg-[color:var(--color-canvas)] text-[color:var(--color-text-quaternary)] shadow-none hover:border-[color:var(--color-border-soft)] hover:bg-[color:var(--color-canvas)]"),
            pressedRing && "ring-1 ring-[color:var(--color-border-strong)] ring-offset-2 ring-offset-[color:var(--color-canvas)]",
          )}
        >
          {transition.order !== null ? (
            <span
              aria-hidden
              data-order-badge=""
              className={cn(
                "absolute -top-2 -left-2 grid size-4 place-items-center rounded-full font-mono text-caption leading-caption font-[var(--font-weight-strong)]",
                transition.order === 1
                  ? "bg-[color:var(--color-indigo-brand)] text-[color:var(--color-text-on-accent)]"
                  : "border border-[color:var(--color-border-strong)] bg-[color:var(--color-elevated)] text-[color:var(--color-text-secondary)]",
              )}
            >
              {transition.order}
            </span>
          ) : null}
          {label}
        </Button>
      </Tooltip>
      {caption ? (
        <span
          aria-hidden
          data-track-caption=""
          className={cn(
            "pointer-events-none absolute top-[calc(100%+4px)] text-caption leading-caption whitespace-nowrap text-[color:var(--color-text-tertiary)] max-xl:hidden",
            captionAt === "start" && "left-0",
          )}
        >
          {caption}
        </span>
      ) : null}
      {transition.inactive && inactiveText ? (
        <span id={whyId} className="sr-only">
          {inactiveText}
        </span>
      ) : null}
    </span>
  );
});
