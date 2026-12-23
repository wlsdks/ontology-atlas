import { Fragment, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { MoreHorizontal } from "lucide-react";
import { Link } from '@/shared/ui/routing/link';
import { Button, Surface, controlClass } from "@/shared/ui";
import { menuItemForKey } from "@/shared/lib/keyboard/menu-keys";
import { transientSurface } from "@/shared/ui/surfaces/transient-surface";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import type { AppAddress } from "@/shared/lib/navigation/app-address";

export interface ProjectMenuItem {
  label: string;
  icon: ReactNode;
  testId: string;
  address?: AppAddress;
  /** Runs after the menu has closed and focus is back on its trigger. */
  onSelect?: (trigger: HTMLButtonElement) => void;
  disabled?: boolean;
  describedBy?: string;
  /** A rule stands above it: another kind of action begins. */
  startsGroup?: boolean;
}

const ITEM_CLASS = controlClass({
  shape: "row",
  size: "md",
  tone: "secondary",
  hoverSurface: "lift",
  hoverInk: "strong",
  className: "w-full gap-2.5 whitespace-nowrap px-2.5 text-left",
});

export function ProjectMoreMenu({ label, items }: { label: string; items: readonly ProjectMenuItem[] }) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])')?.focus();
    const onPointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [open]);

  const close = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };
  const onMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!open) return;
    if (event.key === "Escape") {
      event.stopPropagation();
      close();
      return;
    }
    if (event.key === "Tab") {
      setOpen(false);
      return;
    }
    const item = menuItemForKey(menuRef.current, event.key);
    if (!item) return;
    event.preventDefault();
    item.focus();
  };
  const select = (item: ProjectMenuItem) => {
    close();
    if (triggerRef.current) item.onSelect?.(triggerRef.current);
  };

  return (
    <div ref={containerRef} className="relative" onKeyDown={onMenuKeyDown}>
      <Button
        ref={triggerRef}
        type="button"
        variant="outline"
        size="sm"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        data-testid="project-detail-more"
        onClick={() => setOpen((value) => !value)}
        className="w-8 px-0"
      >
        <MoreHorizontal size={ICON_SIZE.md} aria-hidden />
      </Button>
      <Surface
        ref={menuRef}
        open={open}
        origin="top right"
        role="menu"
        aria-label={label}
        data-testid="project-detail-more-menu"
        {...transientSurface("menu")}
        className="absolute top-full right-0 z-[var(--z-dialog)] mt-1.5 flex min-w-56 flex-col gap-px rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-elevated)] p-1 shadow-[var(--shadow-elevation-2)]"
      >
        {items.map((item, index) => (
          <Fragment key={`${index}-${item.testId}`}>
            {item.startsGroup ? <span role="separator" className="mx-1.5 my-1 h-px bg-[color:var(--color-border-soft)]" /> : null}
            {item.address ? (
            <Link
              {...item.address}
              role="menuitem"
              tabIndex={-1}
              data-testid={item.testId}
              onClick={() => setOpen(false)}
              className={ITEM_CLASS}
            >
              {item.icon}
              {item.label}
            </Link>
          ) : (
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              disabled={item.disabled}
              aria-describedby={item.describedBy}
              data-testid={item.testId}
              onClick={() => select(item)}
              className={ITEM_CLASS}
            >
              {item.icon}
              {item.label}
            </button>
            )}
          </Fragment>
        ))}
      </Surface>
    </div>
  );
}
