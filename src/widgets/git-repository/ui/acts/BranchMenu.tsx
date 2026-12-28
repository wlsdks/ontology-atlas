import { useCallback, useEffect, useEffectEvent, useRef, useState, type RefObject } from "react";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { useEscapeLayer } from "@/shared/lib/overlays/escape-layers";
import { Surface } from "@/shared/ui";
import { menuRow, menuRowNote, menuSurface } from "@/shared/ui/surfaces/menu-surface";
import { transientSurface } from "@/shared/ui/surfaces/transient-surface";

import type { MergeSource } from "../../model/use-merge";

/** What opens it from a row, as assistive technology is told. */
export const BRANCH_MENU_KEYS = "Shift+F10";

const EDGE = 8;
/** On the row the menu is of; its ground stands as under the pointer. No list is drawn again. */
const MARKS = "data-menu-open";
const ITEM = '[role="menuitem"]';

interface Asked {
  source: MergeSource;
  x: number;
  y: number;
  /** Has the keyboard again once the menu closes. */
  focus: HTMLElement | null;
  /** Marked while the menu stands. */
  row: HTMLElement;
}

/** What can be done with a branch, by a right click on its row, or by Shift+F10 or the menu key from it. */
export function BranchMenu({ page, sourceOf, canSwitch, onMerge, onSwitch }: {
  page: RefObject<HTMLElement | null>;
  /** The branch a row stands for; `null` leaves it without a menu, as the checked-out one. */
  sourceOf: (row: HTMLElement) => MergeSource | null;
  /** Another worktree has it open. */
  canSwitch: (source: MergeSource) => boolean;
  onMerge: (source: MergeSource) => void;
  onSwitch: (source: MergeSource) => void;
}) {
  const t = useTranslations("atlasGit.act");
  const [asked, setAsked] = useState<Asked | null>(null);
  const [isOpen, setOpen] = useState(false);
  const menu = useRef<HTMLElement | null>(null);

  const ask = useEffectEvent((event: Event, at: { x: number; y: number } | null) => {
    const row = (event.target as Element).closest<HTMLElement>("[data-side], [data-branch]");
    const source = row && sourceOf(row);
    if (!row || !source) return;
    event.preventDefault();
    const box = row.getBoundingClientRect();
    setAsked({ source, ...(at ?? { x: box.left + EDGE * 4, y: box.bottom }), focus: row.querySelector<HTMLElement>("[data-row-index]"), row });
    setOpen(true);
  });
  useEffect(() => {
    const root = page.current;
    if (!root) return undefined;
    const listening = new AbortController();
    const { signal } = listening;
    root.addEventListener("contextmenu", (event) => ask(event, { x: event.clientX, y: event.clientY }), { signal });
    root.addEventListener("keydown", (event) => {
      if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) ask(event, null);
    }, { signal });
    return () => listening.abort();
  }, [page]);

  const attach = useCallback((element: HTMLElement | null) => {
    menu.current = element;
    if (!element) return;
    // Its size is known only once it is laid out.
    const { width, height } = element.getBoundingClientRect();
    element.style.left = `${Math.max(EDGE, Math.min(parseFloat(element.style.left), window.innerWidth - width - EDGE))}px`;
    element.style.top = `${Math.max(EDGE, Math.min(parseFloat(element.style.top), window.innerHeight - height - EDGE))}px`;
    element.querySelector<HTMLElement>(ITEM)?.focus({ preventScroll: true });
  }, []);
  const close = useCallback(() => {
    setOpen(false);
    if (menu.current?.contains(document.activeElement)) asked?.focus?.focus({ preventScroll: true });
  }, [asked]);
  useEffect(() => {
    if (!isOpen || !asked) return undefined;
    asked.row.setAttribute(MARKS, "");
    return () => asked.row.removeAttribute(MARKS);
  }, [isOpen, asked]);
  useEscapeLayer({ open: isOpen, onEscape: close });
  useEffect(() => {
    if (!isOpen) return undefined;
    const listening = new AbortController();
    const { signal } = listening;
    document.addEventListener("pointerdown", (event) => {
      if (!menu.current?.contains(event.target as Node)) setOpen(false);
    }, { capture: true, signal });
    menu.current?.addEventListener("keydown", (event) => {
      if (event.key === "Tab") return close();
      const items = [...menu.current!.querySelectorAll<HTMLElement>(ITEM)];
      const at = items.indexOf(document.activeElement as HTMLElement);
      const next = { ArrowDown: (at + 1) % items.length, ArrowUp: (at - 1 + items.length) % items.length, Home: 0, End: items.length - 1 }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      event.stopPropagation();
      items[next]?.focus({ preventScroll: true });
    }, { signal });
    return () => listening.abort();
  }, [isOpen, close]);

  if (asked === null) return null;
  const { source, x, y } = asked;
  const item = (label: string, note: string | null, testId: string, act: (source: MergeSource) => void) => (
    <button
      type="button"
      role="menuitem"
      data-testid={testId}
      onClick={() => {
        close();
        act(source);
      }}
      className={menuRow("app", { className: "w-full justify-between gap-6" })}
    >
      {label}
      {note === null ? null : <span className={menuRowNote("app")}>{note}</span>}
    </button>
  );
  return (
    <Surface
      key={`${x} ${y} ${source.name}`}
      ref={attach}
      open={isOpen}
      onExited={() => setAsked(null)}
      origin="top left"
      {...transientSurface("menu")}
      role="menu"
      aria-label={t("merged.menuOf", { branch: source.name })}
      data-testid="git-branch-menu"
      className={cn("fixed z-50 flex w-66 flex-col", menuSurface("app"))}
      style={{ left: x, top: y }}
    >
      {item(t("mergeAsk.go"), t("merged.menuInto"), "git-menu-merge", onMerge)}
      {canSwitch(source) ? item(t("switch"), null, "git-menu-switch", onSwitch) : null}
    </Surface>
  );
}
