import {
  type ComponentPropsWithoutRef,
  type ReactNode,
  forwardRef,
  useEffect,
  useRef,
  useState,
} from "react";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";

import { cn } from "@/shared/lib/cn";
import { keepEscapeForTheLayer } from "@/shared/lib/overlays/escape-layers";

/**
 * Radix tooltip used instead of the HTML `title`: it works with touch, keeps styling consistent
 * and shows on keyboard focus. Several tooltips in one tree share one `TooltipProvider`.
 */
export const TooltipProvider = TooltipPrimitive.Provider;

const focusHandedBack = new WeakSet<Element>();

/**
 * Hands focus back to a control without opening its tooltip. A surface closing onto its opener
 * is not the person arriving there, and an open tooltip is the top dismissable layer, which takes
 * the next Escape from the map's dismissal order.
 */
export function focusWithoutTooltip(element: HTMLElement | null | undefined, options?: FocusOptions) {
  if (!element) return;
  focusHandedBack.add(element);
  try {
    element.focus(options);
  } finally {
    focusHandedBack.delete(element);
  }
}

const TooltipContent = forwardRef<
  HTMLDivElement,
  ComponentPropsWithoutRef<typeof TooltipPrimitive.Content> & { panelClassName?: string }
>(({ className, panelClassName, sideOffset = 6, collisionPadding = 8, ...props }, ref) => (
  <TooltipPrimitive.Content
    ref={ref}
    sideOffset={sideOffset}
    collisionPadding={collisionPadding}
    className={cn(
      className ??
        "atlas-tooltip z-[var(--z-tooltip)] rounded-chip border border-[color:var(--color-indigo-a32)] bg-[color:var(--color-panel)] px-2 py-1 text-label text-[color:var(--color-text-primary)] shadow-[var(--shadow-elevation-1)]",
      panelClassName,
    )}
    {...props}
  />
));
TooltipContent.displayName = "TooltipContent";

export interface TooltipProps {
  /** A ReactNode works, but keep it light: it is also the accessible description. */
  content: ReactNode;
  children: ReactNode;
  side?: TooltipPrimitive.TooltipContentProps["side"];
  /**
   * Aligning to `start` suits a panel under a small glyph: centred, it straddles the trigger
   * and the collision logic slides it somewhere arbitrary.
   */
  align?: TooltipPrimitive.TooltipContentProps["align"];
  withProvider?: boolean;
  delayMs?: number;
  /**
   * Appended to the panel's classes, unlike `className`, which replaces its appearance.
   */
  panelClassName?: string;
  toggleOnPress?: boolean;
  /**
   * What a screen reader hears as the description, where the panel also draws what the trigger's own name
   * already says; `null` for nothing beyond that name. Left out, it hears the panel.
   */
  description?: string | null;
  /** Asked as the hint is about to open: `false` keeps away one that would only repeat what the trigger shows whole. */
  showsWhen?: (trigger: HTMLElement) => boolean;
}

export function Tooltip({
  content,
  children,
  side = "top",
  align,
  withProvider = true,
  delayMs = 300,
  panelClassName,
  toggleOnPress = false,
  description,
  showsWhen,
}: TooltipProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  // No hint while the trigger's own surface is open, nor on the focus it hands back while closing:
  // an open hint would take the next Escape, which belongs to the map.
  const openUnlessExpanded = (next: boolean) => {
    const trigger = triggerRef.current;
    if (next && trigger?.getAttribute("aria-expanded") === "true") return;
    if (next && trigger && showsWhen?.(trigger) === false) return;
    setOpen(next);
  };
  // A hint whose trigger stops being drawn (a breakpoint hides it) points at nothing: Radix would
  // pin it to the window's corner, over the controls there, until the pointer moved.
  useEffect(() => {
    const trigger = triggerRef.current;
    if (!open || !trigger) return;
    const observer = new ResizeObserver(() => {
      if (trigger.getClientRects().length === 0) setOpen(false);
    });
    observer.observe(trigger);
    return () => observer.disconnect();
  }, [open]);
  const inner = (
    <TooltipPrimitive.Root delayDuration={delayMs} open={open} onOpenChange={openUnlessExpanded}>
      <TooltipPrimitive.Trigger
        asChild
        ref={triggerRef}
        {...(description === null ? { "aria-describedby": undefined } : undefined)}
        // A prevented focus skips Radix's open on focus.
        onFocus={(event) => {
          if (focusHandedBack.has(event.currentTarget)) event.preventDefault();
        }}
        onPointerDown={toggleOnPress ? (event) => event.preventDefault() : undefined}
        onClick={
          toggleOnPress
            ? (event) => {
                event.preventDefault();
                setOpen((wasOpen) => !wasOpen);
              }
            : undefined
        }
      >
        {children}
      </TooltipPrimitive.Trigger>
      {/* Unmounted once closed: Radix keeps a closing panel as the top dismissable layer, where it takes the next Escape. */}
      {open && <TooltipPrimitive.Portal>
        <TooltipContent aria-label={description === null ? " " : description} side={side} align={align} panelClassName={panelClassName} onEscapeKeyDown={keepEscapeForTheLayer}
          onPointerDownOutside={(event) => {
            if (toggleOnPress && triggerRef.current?.contains(event.target as Node)) event.preventDefault();
          }}
        >
          {content}
        </TooltipContent>
      </TooltipPrimitive.Portal>}
    </TooltipPrimitive.Root>
  );
  if (!withProvider) return inner;
  return <TooltipProvider delayDuration={delayMs}>{inner}</TooltipProvider>;
}
