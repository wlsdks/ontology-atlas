import { useRef, type KeyboardEvent, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronDown } from "lucide-react";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { menuItemForKey } from "@/shared/lib/keyboard/menu-keys";
import { useDismissibleMenu } from "@/shared/lib/overlays/use-dismissible-menu";
import { ChromeGroup, ChromeSegment } from "@/shared/ui/controls/chrome-group";
import { menuRow, menuRowNote, menuSurface } from "@/shared/ui/surfaces/menu-surface";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import type { RemoteAction } from "@/widgets/atlas-git-panel";

import type { Press, WaitReason } from "../../model/sync-bar";

export interface SyncMenuItem {
  kind: RemoteAction;
  label: string;
  press: Press;
  /** What the title bar has no room to say of it, each on a line of its own. */
  notes: readonly ReactNode[];
}

/** Fetch, Pull and Push behind one press, for a title bar too narrow for the three: it shows the two counts, or its name while nothing waits. */
export function SyncMenu({ items, toPull, toPush, words, onPress, className }: {
  items: readonly SyncMenuItem[];
  toPull: number;
  toPush: number;
  /** The words of the act that runs, in place of the name. */
  words: string | null;
  onPress: (kind: RemoteAction, waits: WaitReason | null) => void;
  className: string;
}) {
  const t = useTranslations("atlasGit");
  const { open, setOpen, ref } = useDismissibleMenu({ closeOnFocusAway: true });
  const menu = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const name = words ?? t("track.remoteBare");
  const hasCounts = toPull > 0 || toPush > 0;
  const spoken = [name, toPull > 0 && t("bar.toPull", { count: toPull }), toPush > 0 && t("bar.toPush", { count: toPush })].filter(Boolean).join(", ");
  const onKeyDown = (event: KeyboardEvent) => {
    const item = open ? menuItemForKey(menu.current, event.key) : null;
    if (!item) return;
    event.preventDefault();
    item.focus();
  };
  return (
    <div ref={ref} className={cn("relative shrink-0", className)} onKeyDown={onKeyDown}>
      <ChromeGroup className="bg-[color:var(--color-overlay-1)] shadow-none">
        <ChromeSegment
          ref={opener}
          data-testid="git-sync-menu"
          tone="secondary"
          emphasis={items.some((item) => item.press.calls)}
          active={open}
          aria-label={spoken}
          title={spoken}
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          badge={
            <>
              {toPull > 0 ? <Count icon={<ArrowDown size={ICON_SIZE.sm} />} count={toPull} /> : null}
              {toPush > 0 ? <Count icon={<ArrowUp size={ICON_SIZE.sm} />} count={toPush} /> : null}
              <ChevronDown size={ICON_SIZE.sm} aria-hidden className="shrink-0 text-[color:var(--color-text-quaternary)]" />
            </>
          }
        >
          {hasCounts && words === null ? null : name}
        </ChromeSegment>
      </ChromeGroup>
      {open ? (
        <div ref={menu} role="menu" aria-label={t("track.remoteBare")} className={cn(menuSurface("app"), "absolute top-full right-0 z-10 mt-1.5 w-72")}>
          {items.map(({ kind, label, press, notes }, index) => (
            <button
              key={kind}
              type="button"
              role="menuitem"
              autoFocus={index === 0}
              aria-disabled={press.waits !== null}
              data-testid={`git-menu-${kind}`}
              onClick={() => {
                opener.current?.focus({ preventScroll: true });
                setOpen(false);
                onPress(kind, press.waits);
              }}
              className={menuRow("app")}
            >
              <span className="flex min-w-0 flex-col">
                <span className={cn(press.waits !== null && "text-[color:var(--color-text-tertiary)]")}>{label}</span>
                {notes.map((note, line) => (
                  <span key={line} className={cn(menuRowNote("app"), "whitespace-normal")}>{note}</span>
                ))}
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function Count({ icon, count }: { icon: ReactNode; count: number }) {
  return (
    <span aria-hidden className="inline-flex shrink-0 items-center gap-0.5 tabular-nums">
      {icon}
      {count}
    </span>
  );
}
