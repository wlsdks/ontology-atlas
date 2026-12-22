import { useCallback, useEffect, useRef } from "react";
import { useEscapeLayer } from "@/shared/lib/overlays/escape-layers";
import { transientSurface } from "@/shared/ui/surfaces/transient-surface";
import { Copy, FileText, GitBranch, Maximize2, Route } from "lucide-react";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { Link } from '@/shared/ui/routing/link';
import { controlClass, RowButton, Surface } from "@/shared/ui";
import { currentFloatingRightBound } from "@/shared/lib/overlays/right-dock-reserve";
import type { AppAddress } from "@/shared/lib/navigation/app-address";

/**
 * Node right-click context menu, opened only when the right-click hit a node (`onContextMenuNode`): the popover (click) is information, this menu is
 * actions (the detail panel's 4 rows plus the opt-in "full detail" link). Hand-rolled like `ShortcutSheet` and `SearchPalette`, since a cursor-anchored
 * menu of 5 static items needs no new dependency. The caller owns closing; this reports Escape, Tab and an outside press.
 */
interface OntologyMapContextMenuLabels {
  actionDocument: string;
  /**
   * The label used instead of `actionDocument` for a node with no `.md` of its
   * own (a concept named only in another document's relation key). The link goes
   * not to "this concept's document" but to "the document that wrote this concept
   * down", so the label has to say that.
   */
  actionMentionDocument: string;
  /** The hover one-liner for the item above — why it goes to a different document. */
  actionMentionDocumentTip: string;
  actionEditRelations: string;
  actionCopyHandoff: string;
  actionPath: string;
  openFullDetail: string;
}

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
  /** **This node's own** document. null when it has no `.md` of its own. */
  documentAddress: AppAddress | null;
  /** With no document of its own, another document that wrote this node down. Rendered under an honest label when present. */
  mentionDocumentAddress?: AppAddress | null;
  meaningEditAddress: AppAddress | null;
  labels: OntologyMapContextMenuLabels;
  onCopyHandoff: () => void;
  onSetPathSource: () => void;
  onOpenFullDetail: () => void;
  onClose: () => void;
  /** The menu's accessible name — it names the node the actions apply to. */
  ariaLabel: string;
}

/** Static estimate of the menu's own footprint (5 items + 1 divider, `p-1` padding) — good enough for the edge clamp below without a measure-then-reposition double-render. */
const MENU_WIDTH = 200;
const MENU_HEIGHT_ESTIMATE = 210;
const VIEWPORT_MARGIN = 8;

export function clampContextMenuPosition(
  position: { x: number; y: number },
  viewport: { width: number; height: number },
): { x: number; y: number } {
  const maxX = Math.max(VIEWPORT_MARGIN, viewport.width - MENU_WIDTH - VIEWPORT_MARGIN);
  const maxY = Math.max(VIEWPORT_MARGIN, viewport.height - MENU_HEIGHT_ESTIMATE - VIEWPORT_MARGIN);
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
/** For the `<Link>`/`<span>` siblings — must be byte-identical to what `<RowButton>` emits. */
const MENU_ITEM_CLASS = controlClass({ shape: "row", size: "md", className: MENU_ITEM_LOCAL });
// `<Link>`/`<span>` cannot take the `disabled:` variant, so the dimming is
// written directly — at the same step as the value layer's disabled dim (the 55
// in `CONTROL_DISABLED_CLASS`). This is where it had drifted to 40.
const MENU_ITEM_DISABLED_CLASS = "pointer-events-none opacity-55";

const ENABLED_ITEM_SELECTOR = '[role="menuitem"]:not([aria-disabled="true"])';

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
  menu?.querySelector<HTMLElement>(ENABLED_ITEM_SELECTOR)?.focus({ preventScroll: true });
}

export function OntologyMapContextMenu({
  open,
  onExited,
  position,
  documentAddress,
  mentionDocumentAddress = null,
  meaningEditAddress,
  labels,
  onCopyHandoff,
  onSetPathSource,
  onOpenFullDetail,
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
      const items = [...menu.querySelectorAll<HTMLElement>(ENABLED_ITEM_SELECTOR)];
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
        });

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
      className="fixed z-50 flex w-[200px] flex-col gap-0.5 rounded-[var(--map-panel-row-radius)] border border-[color:var(--map-panel-border)] bg-[color:var(--map-panel-surface)] p-1 shadow-[var(--map-panel-shadow)]"
      style={{ left: anchor.x, top: anchor.y }}
    >
      {documentAddress ? (
        <Link
          {...documentAddress}
          role="menuitem"
          data-testid="map-context-menu-document"
          className={MENU_ITEM_CLASS}
        >
          <FileText size={ICON_SIZE.md} aria-hidden="true" />
          {labels.actionDocument}
        </Link>
      ) : mentionDocumentAddress ? (
        // A node with no document of its own — deleting the link would lose
        // "where is this concept written down". It stays, under a label that
        // names its destination.
        <Link
          {...mentionDocumentAddress}
          role="menuitem"
          title={labels.actionMentionDocumentTip}
          data-testid="map-context-menu-mention-document"
          className={MENU_ITEM_CLASS}
        >
          <FileText size={ICON_SIZE.md} aria-hidden="true" />
          {labels.actionMentionDocument}
        </Link>
      ) : (
        <span
          role="menuitem"
          aria-disabled="true"
          data-testid="map-context-menu-document"
          className={[MENU_ITEM_CLASS, MENU_ITEM_DISABLED_CLASS].join(" ")}
        >
          <FileText size={ICON_SIZE.md} aria-hidden="true" />
          {labels.actionDocument}
        </span>
      )}
      {meaningEditAddress ? (
        <Link
          {...meaningEditAddress}
          role="menuitem"
          data-testid="map-context-menu-edit"
          className={MENU_ITEM_CLASS}
        >
          <GitBranch size={ICON_SIZE.md} aria-hidden="true" />
          {labels.actionEditRelations}
        </Link>
      ) : null}
      <RowButton
        role="menuitem"
        size="md"
        onClick={onCopyHandoff}
        data-testid="map-context-menu-handoff"
        className={MENU_ITEM_LOCAL}
      >
        <Copy size={ICON_SIZE.md} aria-hidden="true" />
        {labels.actionCopyHandoff}
      </RowButton>
      <RowButton
        role="menuitem"
        size="md"
        onClick={onSetPathSource}
        data-testid="map-context-menu-path"
        className={MENU_ITEM_LOCAL}
      >
        <Route size={ICON_SIZE.md} aria-hidden="true" />
        {labels.actionPath}
      </RowButton>
      <div className="my-0.5 border-t border-[color:var(--map-panel-divider)]" />
      <RowButton
        role="menuitem"
        size="md"
        onClick={onOpenFullDetail}
        data-testid="map-context-menu-full-detail"
        className={MENU_ITEM_LOCAL}
      >
        <Maximize2 size={ICON_SIZE.md} aria-hidden="true" />
        {labels.openFullDetail}
      </RowButton>
    </Surface>
  );
}
