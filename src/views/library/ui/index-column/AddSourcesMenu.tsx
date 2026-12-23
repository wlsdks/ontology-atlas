import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { useTranslations } from "use-intl";
import { CloudDownload, FilePlus2, FolderPlus, Search } from "lucide-react";

import { menuItemForKey } from "@/shared/lib/keyboard/menu-keys";
import { cn } from "@/shared/lib/cn";
import { ActionFeedbackGlyph, type ActionFeedbackState } from "@/shared/motion/status-glyphs/ActionFeedbackGlyph";
import { RowButton, Surface } from "@/shared/ui";
import { controlClass } from "@/shared/ui/control-class";
import { transientSurface } from "@/shared/ui/surfaces/transient-surface";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import { IndexGlyph } from "./IndexGlyph";
import { INDEX_LIST_INSET, INDEX_ROW_INSET } from "./index-column-layout";

/** One row, Add sources, that opens the three ways to add: files, what the folder already holds, and another service. */
export function AddSourcesMenu({ feedback, busy, onAddFiles, onFindDocuments, onImportFromService, t }: {
  /** How the last Add files went, on the row itself, since the menu has closed by then. */
  feedback: ActionFeedbackState;
  busy: boolean;
  onAddFiles: () => void;
  onFindDocuments: () => void;
  onImportFromService: () => void;
  t: ReturnType<typeof useTranslations<"library">>;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLElement | null>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [open]);

  // The menu mounts a frame after `open` turns true, so its first item takes focus as it mounts.
  const focusOnMount = useCallback((item: HTMLButtonElement | null) => item?.focus({ preventScroll: true }), []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!open) return;
    const item = menuItemForKey(menuRef.current, event.key);
    if (item) {
      event.preventDefault();
      item.focus();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  };

  const ways: { id: string; icon: ReactNode; name: string; line: string; onPress: () => void }[] = [
    { id: "library-add-files", icon: <FilePlus2 size={ICON_SIZE.sm} aria-hidden />, name: t("sources.add"), line: t("sources.addTooltip"), onPress: onAddFiles },
    { id: "library-find-documents", icon: <Search size={ICON_SIZE.sm} aria-hidden />, name: t("sources.find"), line: t("sources.findTooltip"), onPress: onFindDocuments },
    { id: "library-import-open", icon: <CloudDownload size={ICON_SIZE.sm} aria-hidden />, name: t("sources.import"), line: t("sources.importTooltip"), onPress: onImportFromService },
  ];

  return (
    <div ref={containerRef} data-testid="library-source-actions" onKeyDown={onKeyDown} className={cn("relative flex flex-col", INDEX_LIST_INSET)}>
      <RowButton
        ref={triggerRef}
        data-testid="library-add-sources"
        aria-haspopup="menu"
        aria-controls={open ? menuId : undefined}
        aria-expanded={open}
        aria-busy={feedback === "working" || undefined}
        onClick={() => setOpen((current) => !current)}
        disabled={busy}
        hoverSurface="lift"
        hoverInk="strong"
        className={cn("w-full justify-start", INDEX_ROW_INSET)}
      >
        <IndexGlyph>
          <ActionFeedbackGlyph state={feedback} icon={<FolderPlus size={ICON_SIZE.sm} className="opacity-60" aria-hidden />} size={ICON_SIZE.sm} />
        </IndexGlyph>
        <span className="min-w-0 truncate">{t("sources.addMenu")}</span>
      </RowButton>
      <Surface
        ref={menuRef}
        id={menuId}
        open={open}
        origin="top left"
        role="menu"
        aria-label={t("sources.addMenu")}
        data-testid="library-add-sources-menu"
        {...transientSurface("menu")}
        className="absolute inset-x-3 top-full z-10 mt-1 flex flex-col gap-0.5 rounded-card border border-[color:var(--color-border-strong)] bg-[color:var(--color-elevated)] p-1 shadow-[var(--shadow-elevation-2)]"
      >
        {ways.map((way, index) => (
          <button
            key={way.id}
            ref={index === 0 ? focusOnMount : undefined}
            type="button"
            role="menuitem"
            tabIndex={-1}
            data-testid={way.id}
            onClick={() => {
              setOpen(false);
              // A dialog the way opens gives focus back to the row, not to an item that is gone.
              triggerRef.current?.focus({ preventScroll: true });
              way.onPress();
            }}
            className={controlClass({
              shape: "row", size: "sm", tone: "secondary", hoverSurface: "lift", hoverInk: "strong",
              className: "h-auto w-full items-start gap-2 py-2 text-left",
            })}
          >
            <span className="flex h-5 flex-none items-center opacity-60">{way.icon}</span>
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="text-body leading-body text-[color:var(--color-text-primary)] [word-break:keep-all]">{way.name}</span>
              <span className="text-label leading-label text-[color:var(--color-text-tertiary)] [word-break:keep-all]">{way.line}</span>
            </span>
          </button>
        ))}
      </Surface>
    </div>
  );
}
