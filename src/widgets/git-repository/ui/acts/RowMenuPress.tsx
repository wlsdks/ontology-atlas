import { MoreHorizontal } from "lucide-react";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { controlClass } from "@/shared/ui";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

/** What opens the menu from a row, as assistive technology is told. */
export const ROW_MENU_KEYS = "Shift+F10";
/** On the press, by which `RowMenu` hears it. */
export const ROW_MENU_PRESS = "[data-row-menu]";

/** What the press stands over gives it its place while it is seen. The row's line is the `group/row`. */
export const UNDER_ROW_MENU = "group-hover/row:invisible group-has-focus-visible/row:invisible group-data-menu-open/row:invisible";

/**
 * The menu of a row, seen while the pointer or the keyboard is on it. The row itself takes the keyboard and opens
 * the menu with its keys, so this is no stop of its own.
 */
export function RowMenuPress({ className }: { className: string }) {
  const t = useTranslations("atlasGit.act");
  return (
    <button
      type="button"
      tabIndex={-1}
      data-row-menu=""
      data-testid="git-row-menu"
      aria-label={t("rowMenu")}
      aria-haspopup="menu"
      className={cn(
        controlClass({ shape: "icon", tone: "secondary", hoverInk: "strong" }),
        "pointer-events-auto absolute z-1 size-7 rounded-chip bg-[color:var(--color-overlay-3)] opacity-0 group-hover/row:opacity-100 group-has-focus-visible/row:opacity-100 group-data-menu-open/row:opacity-100",
        className,
      )}
    >
      <MoreHorizontal aria-hidden size={ICON_SIZE.md} />
    </button>
  );
}
