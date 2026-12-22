import { Fragment, useCallback, useEffect, useRef } from "react";
import { useEscapeLayer } from "@/shared/lib/overlays/escape-layers";
import { transientSurface } from "@/shared/ui/surfaces/transient-surface";
import { Link } from '@/shared/ui/routing/link';
import { controlClass, RowButton, Surface } from "@/shared/ui";
import { currentFloatingRightBound } from "@/shared/lib/overlays/right-dock-reserve";
import type { DetailActionItem } from "./detail-panel/DetailActionMenu";

/**
 * Node right-click context menu, opened only when the right-click hit a node (`onContextMenuNode`): the panel is information and acts, this menu is
 * the same acts by the same names, and the path action, which starts from the map. Hand-rolled like `ShortcutSheet` and `SearchPalette`, since a
 * cursor-anchored menu of static items needs no new dependency. The caller owns closing; this reports Escape, Tab and an outside press.
 */
export interface OntologyMapContextMenuProps {
  /**
   * Whether it is open. **Closing is not an immediate unmount** — `Surface` opens
   * an exit window, and the parent holds the last model for its duration.
   */
  open: boolean;
  /** Once, after the exit finishes. Only for work that belongs to unmount, such as focus return. */
  onExited?: () => void;
  /** Viewport-space anchor (the right-click's `clientX`/`clientY`). */
  position: { x: number; y: number };
  /** What can be done with the node, a line between two groups; an empty group is not drawn. */
  groups: readonly (readonly DetailActionItem[])[];
  onClose: () => void;
  /** The menu's accessible name — it names the node the actions apply to. */
  ariaLabel: string;
}

/** The menu's own footprint, close enough for the edge clamp below without a measure-then-reposition double render. */
const MENU_WIDTH = 220;
const ITEM_HEIGHT = 34;
const GROUP_GAP = 7;
const MENU_CHROME = 10;
const VIEWPORT_MARGIN = 8;

export function clampContextMenuPosition(
  position: { x: number; y: number },
  viewport: { width: number; height: number },
  menuHeight: number,
): { x: number; y: number } {
  const maxX = Math.max(VIEWPORT_MARGIN, viewport.width - MENU_WIDTH - VIEWPORT_MARGIN);
  const maxY = Math.max(VIEWPORT_MARGIN, viewport.height - menuHeight - VIEWPORT_MARGIN);
  return {
    x: Math.min(Math.max(position.x, VIEWPORT_MARGIN), maxX),
    y: Math.min(Math.max(position.y, VIEWPORT_MARGIN), maxY),
  };
}

/**
 * The only values true in this one place for a menu item: the map panel's scoped tokens (radius, ink, hover surface); shape, size and alignment come from
 * `controlClass({ shape: "row" })`. `row` has no radius in the ramp, so only the radius is added, `--radius-chip` (= `--map-panel-row-radius`).
 */
const MENU_ITEM_LOCAL =
  "rounded-chip text-[color:var(--map-panel-text-secondary)] hover:bg-[color:var(--map-panel-row-hover)]";
/** For the `<Link>` siblings — must be byte-identical to what `<RowButton>` emits. */
const MENU_ITEM_CLASS = controlClass({ shape: "row", size: "md", className: MENU_ITEM_LOCAL });
const ITEM_SELECTOR = '[role="menuitem"]';

/**
 * The next item for a menu key, or null when the key is not the menu's. Roving is
 * cyclic, the WAI-ARIA menu pattern: past the last item comes the first.
 */
function nextContextMenuItemIndex(key: string, current: number, count: number): number | null {
  if (count === 0) return null;
  switch (key) {
    case "ArrowDown":
      return current < 0 ? 0 : (current + 1) % count;
    case "ArrowUp":
      return current < 0 ? count - 1 : (current - 1 + count) % count;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

function focusFirstItem(menu: HTMLElement | null) {
  menu?.querySelector<HTMLElement>(ITEM_SELECTOR)?.focus({ preventScroll: true });
}

export function OntologyMapContextMenu({
  open,
  onExited,
  position,
  groups,
  onClose,
  ariaLabel,
}: OntologyMapContextMenuProps) {
  const menuRef = useRef<HTMLElement | null>(null);

  /*
   * Focus moves to the first item on open so arrow keys belong to the menu; otherwise the canvas's
   * keyboard walk would hear them and change the selection. The surface mounts the menu a commit
   * after `open`, so the menu takes focus as it mounts; one reopened in its exit window is mounted
   * already and takes it as `open` returns.
   */
  const attachMenu = useCallback((menu: HTMLElement | null) => {
    menuRef.current = menu;
    focusFirstItem(menu);
  }, []);
  useEffect(() => {
    if (open) focusFirstItem(menuRef.current);
  }, [open]);

  // Bound natively: `Surface` passes no key handlers through, and the listener
  // only lives while the menu is open.
  useEffect(() => {
    const menu = menuRef.current;
    if (!open || !menu) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Tab") {
        // A menu is one stop: Tab leaves it, and leaving closes it.
        onClose();
        return;
      }
      const items = [...menu.querySelectorAll<HTMLElement>(ITEM_SELECTOR)];
      const current = items.findIndex((item) => item === document.activeElement);
      const next = nextContextMenuItemIndex(event.key, current, items.length);
      if (next === null) return;
      event.preventDefault();
      event.stopPropagation();
      items[next]?.focus({ preventScroll: true });
    };
    menu.addEventListener("keydown", handleKeyDown);
    return () => menu.removeEventListener("keydown", handleKeyDown);
  }, [onClose, open]);

  useEscapeLayer({ open, onEscape: onClose });

  // It does not close again during the exit window: a leaked outside click would cancel the parent's next right-click in the same frame.
  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        onClose();
      }
    };
    // Capture phase: the canvas's own pointerdown handler runs in bubble
    // phase and doesn't call `stopPropagation`, so a bubble-phase listener
    // here would still fire correctly — capture is used defensively so an
    // ancestor `stopPropagation` elsewhere can never swallow the dismiss.
    document.addEventListener("pointerdown", handlePointerDown, true);
    return () => document.removeEventListener("pointerdown", handlePointerDown, true);
  }, [onClose, open]);

  const shown = groups.filter((group) => group.length > 0);
  const height = shown.flat().length * ITEM_HEIGHT + (shown.length - 1) * GROUP_GAP + MENU_CHROME;
  const anchor =
    typeof window === "undefined"
      ? position
      : clampContextMenuPosition(position, {
          /*
           * The right wall is the map's edge, not the screen's: with a conversation panel to the right, the
           * screen width would put the menu on top of that panel.
           */
          width: currentFloatingRightBound(),
          height: window.innerHeight,
        }, height);

  return (
    // It grows from the cursor — the anchor is the menu's top-left, so the entry
    // origin is there too. (A menu born at its centre loses where it came from.)
    <Surface
      open={open}
      onExited={onExited}
      origin="top left"
      ref={attachMenu}
      {...transientSurface("menu")}
      role="menu"
      aria-label={ariaLabel}
      data-testid="map-context-menu"
      className="fixed z-50 flex w-[220px] flex-col gap-0.5 rounded-[var(--map-panel-row-radius)] border border-[color:var(--map-panel-border)] bg-[color:var(--map-panel-surface)] p-1 shadow-[var(--map-panel-shadow)]"
      style={{ left: anchor.x, top: anchor.y }}
    >
      {shown.map((group, index) => (
        <Fragment key={group[0]!.testId}>
          {index > 0 ? <div className="my-0.5 border-t border-[color:var(--map-panel-divider)]" /> : null}
          {group.map((item) =>
            item.address ? (
              <Link key={item.testId} {...item.address} role="menuitem" title={item.title} data-testid={item.testId} className={MENU_ITEM_CLASS}>
                {item.icon}
                <span className="min-w-0 truncate">{item.label}</span>
              </Link>
            ) : (
              <RowButton
                key={item.testId}
                role="menuitem"
                size="md"
                title={item.title}
                onClick={() => {
                  onClose();
                  item.onSelect?.();
                }}
                data-testid={item.testId}
                className={MENU_ITEM_LOCAL}
              >
                {item.icon}
                <span className="min-w-0 truncate">{item.label}</span>
              </RowButton>
            ),
          )}
        </Fragment>
      ))}
    </Surface>
  );
}
