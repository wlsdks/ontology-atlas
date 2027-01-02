import { type KeyboardEvent as ReactKeyboardEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, MoreHorizontal } from "lucide-react";
import { cn } from "@/shared/lib/cn";
import { useEscapeLayer } from "@/shared/lib/overlays/escape-layers";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { Link } from '@/shared/ui/routing/link';
import { controlClass, Surface } from "@/shared/ui";
import { menuItemForKey } from "@/shared/lib/keyboard/menu-keys";
import { menuRow, menuRowNote, menuSurface } from "@/shared/ui/surfaces/menu-surface";
import { transientSurface } from "@/shared/ui/surfaces/transient-surface";
import { panelActionClass } from "./PanelFooter";
import type { AppAddress } from "@/shared/lib/navigation/app-address";

export interface DetailActionItem {
  label: string;
  icon: ReactNode;
  testId: string;
  /** What a hover says where the label alone would leave a question. */
  title?: string;
  address?: AppAddress;
  onSelect?: () => void;
  /** Why it cannot be pressed here: it stands with these words under its label. */
  lacks?: string | null;
}

const TRIGGER_SKIN =
  "border-[color:var(--map-panel-action-border)] bg-[color:var(--map-panel-action-surface)] hover:border-[color:var(--map-panel-domain-border-hover)] hover:bg-[color:var(--map-panel-row-hover)]";

/** The panel's box inside its own side padding, which an open menu never leaves. */
function panelLimits(anchor: HTMLElement): { left: number; right: number } | null {
  const panel = anchor.closest<HTMLElement>('[data-testid="map-detail-panel"]');
  if (!panel) return null;
  const pad = Number.parseFloat(getComputedStyle(panel).getPropertyValue("--map-panel-pad")) || 0;
  const box = panel.getBoundingClientRect();
  return { left: box.left + pad, right: box.right - pad };
}

/** One action stands as itself, labelled with its own name; two or more open a menu above the trigger. */
export function DetailActionMenu({
  label,
  triggerTestId,
  menuTestId,
  iconOnly = false,
  open,
  onOpenChange,
  items,
}: {
  label: string;
  triggerTestId: string;
  menuTestId: string;
  iconOnly?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: readonly DetailActionItem[];
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLElement | null>(null);
  const [placement, setPlacement] = useState<{ maxWidth: number; right: number } | null>(null);

  useEscapeLayer({
    open,
    onEscape: () => {
      onOpenChange(false);
      triggerRef.current?.focus();
    },
  });
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) onOpenChange(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [open, onOpenChange]);

  // The menu's right edge stands on the trigger's and moves past it by what its left edge would lose:
  // the panel clips what leaves it, and enlarged labels are wider than the room beside the trigger.
  const placeOnMount = useCallback((menu: HTMLElement | null) => {
    menuRef.current = menu;
    const container = containerRef.current;
    const limits = menu && container ? panelLimits(container) : null;
    if (!menu || !container || !limits) return;
    const maxWidth = limits.right - limits.left;
    const left = container.getBoundingClientRect().right - Math.min(menu.offsetWidth, maxWidth);
    setPlacement({ maxWidth, right: Math.min(0, left - limits.left) });
  }, []);

  // The menu mounts a frame after `open` turns true, so its first item takes focus as it mounts.
  const focusOnMount = useCallback((item: HTMLElement | null) => item?.focus({ preventScroll: true }), []);

  const onMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!open) return;
    if (event.key === "Tab") {
      onOpenChange(false);
      return;
    }
    const item = menuItemForKey(menuRef.current, event.key);
    if (!item) return;
    // Arrows walk the map elsewhere; inside an open menu they are the menu's.
    event.preventDefault();
    event.stopPropagation();
    item.focus();
  };

  if (items.length === 0) return null;
  const [only] = items as [DetailActionItem];
  if (items.length === 1 && !only.lacks) {
    return only.address ? (
      <Link {...only.address} data-testid={only.testId} className={panelActionClass(false)}>
        {only.label}
      </Link>
    ) : (
      <button type="button" data-testid={only.testId} onClick={only.onSelect} className={panelActionClass(false)}>
        {only.label}
      </button>
    );
  }
  const itemClass = menuRow("map");
  return (
    <div ref={containerRef} className="relative" onKeyDown={onMenuKeyDown}>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        data-testid={triggerTestId}
        onClick={() => onOpenChange(!open)}
        // The icon-only trigger is the 32px icon step (`lg`), the height of the `Button sm` in its row.
        className={controlClass({
          shape: iconOnly ? "icon" : "chip",
          size: iconOnly ? "lg" : "md",
          tone: "default",
          className: TRIGGER_SKIN,
        })}
      >
        {iconOnly ? <MoreHorizontal size={ICON_SIZE.md} aria-hidden /> : label}
        {!iconOnly ? (
          <ChevronDown
            size={ICON_SIZE.sm}
            aria-hidden
            className="transition-transform duration-[var(--motion-fast)]"
            style={{ transform: open ? "rotate(180deg)" : "rotate(0deg)" }}
          />
        ) : null}
      </button>
      {/* A layer above the panel, one step lighter than it. */}
      <Surface
        ref={placeOnMount}
        open={open}
        origin="bottom right"
        role="menu"
        aria-label={label}
        data-testid={menuTestId}
        {...transientSurface("menu")}
        style={placement ?? undefined}
        className={cn("absolute bottom-full right-0 z-30 mb-1.5 flex w-max min-w-44 flex-col", menuSurface("map"))}
      >
        {items.map((item, index) =>
          item.address ? (
            <Link
              key={item.testId}
              {...item.address}
              ref={index === 0 ? focusOnMount : undefined}
              role="menuitem"
              tabIndex={-1}
              data-testid={item.testId}
              onClick={() => onOpenChange(false)}
              className={itemClass}
            >
              {item.icon}
              <span className="min-w-0 truncate">{item.label}</span>
            </Link>
          ) : (
            <button
              key={item.testId}
              ref={index === 0 ? focusOnMount : undefined}
              type="button"
              role="menuitem"
              tabIndex={-1}
              data-testid={item.testId}
              aria-disabled={item.lacks ? true : undefined}
              onClick={() => {
                if (item.lacks) return;
                onOpenChange(false);
                // What the action opens takes focus from here and gives it back here.
                triggerRef.current?.focus();
                item.onSelect?.();
              }}
              className={cn(itemClass, item.lacks && "cursor-default")}
            >
              {item.icon}
              {item.lacks ? (
                <span className={cn("flex max-w-60 min-w-0 flex-col", menuRowNote("map"))}>
                  <span className="text-body">{item.label}</span>
                  <span className="[word-break:keep-all]">{item.lacks}</span>
                </span>
              ) : <span className="min-w-0 truncate">{item.label}</span>}
            </button>
          ),
        )}
      </Surface>
    </div>
  );
}
