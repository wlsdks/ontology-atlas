import { useCallback, useEffect, useEffectEvent, useRef, useState, type RefObject } from "react";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { useEscapeLayer } from "@/shared/lib/overlays/escape-layers";
import { Surface } from "@/shared/ui";
import { menuRow, menuRowNote, menuSurface } from "@/shared/ui/surfaces/menu-surface";
import { transientSurface } from "@/shared/ui/surfaces/transient-surface";

import type { MergeSource } from "../../model/use-merge";
import { ROW_MENU_PRESS } from "./RowMenuPress";

/** What a row stands for, as far as the menu can act on it. */
export interface MenuOf {
  name: string;
  /** A branch that is not the checked-out one. */
  branch: MergeSource | null;
  /** The default branch has its changes as another commit, so a merge would bring them twice. */
  hasLanded: boolean;
  /** Where a new branch can start. */
  start: { name: string; commit: string } | null;
  /** The commit of the row, whole. */
  hash: string | null;
  /** A local branch, whose name can be changed here unless another worktree has it open. */
  rename: { branch: string; isOpenElsewhere: boolean } | null;
}

/** As many of a hash's letters as the page of a commit shows. */
const SHOWN = 10;
const EDGE = 8;
/** On the row the menu is of; its ground stands as under the pointer. No list is drawn again. */
const MARKS = "data-menu-open";
const ITEM = '[role="menuitem"]';

interface Asked {
  of: MenuOf;
  x: number;
  y: number;
  /** Has the keyboard again once the menu closes. */
  focus: HTMLElement | null;
  /** Marked while the menu stands. */
  row: HTMLElement;
}

/** What can be done with the branch, the tag or the commit of a row: by the press on it, a right click, Shift+F10 or the menu key. */
export function RowMenu({ page, menuOf, canSwitch, onMerge, onSwitch, onNewBranch, onRename, onCopyHash }: {
  page: RefObject<HTMLElement | null>;
  /** `null` leaves a row without a menu. */
  menuOf: (row: HTMLElement) => MenuOf | null;
  /** Not where another worktree has it open. */
  canSwitch: (source: MergeSource) => boolean;
  onMerge: (source: MergeSource) => void;
  onSwitch: (source: MergeSource) => void;
  onNewBranch: (start: { name: string; commit: string }) => void;
  onRename: (branch: string) => void;
  onCopyHash: (hash: string) => void;
}) {
  const t = useTranslations("atlasGit.act");
  const [asked, setAsked] = useState<Asked | null>(null);
  const [isOpen, setOpen] = useState(false);
  const menu = useRef<HTMLElement | null>(null);

  const ask = useEffectEvent((event: Event, at: { x: number; y: number } | null) => {
    const row = (event.target as Element).closest<HTMLElement>("[data-side], [data-commit], [data-band]");
    const of = row && menuOf(row);
    if (!row || !of) return;
    event.preventDefault();
    const box = row.getBoundingClientRect();
    setAsked({ of, ...(at ?? { x: box.left + EDGE * 4, y: box.bottom }), focus: row.querySelector<HTMLElement>("[data-row-index], [aria-haspopup]"), row });
    setOpen(true);
  });
  useEffect(() => {
    const root = page.current;
    if (!root) return undefined;
    const listening = new AbortController();
    const { signal } = listening;
    root.addEventListener("contextmenu", (event) => ask(event, { x: event.clientX, y: event.clientY }), { signal });
    root.addEventListener("click", (event) => {
      const press = (event.target as Element).closest(ROW_MENU_PRESS);
      if (press === null) return;
      const box = press.getBoundingClientRect();
      ask(event, { x: box.left, y: box.bottom + EDGE / 2 });
    }, { signal });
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
  const { of: { name, branch, hasLanded, start, hash, rename }, x, y } = asked;
  const item = (label: string, note: string | null, testId: string, act: (() => void) | null) => (
    <button
      type="button"
      role="menuitem"
      data-testid={testId}
      aria-disabled={act === null || undefined}
      onClick={() => {
        if (act === null) return;
        close();
        act();
      }}
      className={menuRow("app", { className: cn("w-full justify-between gap-6", act === null && "cursor-default text-[color:var(--color-text-tertiary)]") })}
    >
      {label}
      {note === null ? null : <span className={menuRowNote("app")}>{note}</span>}
    </button>
  );
  return (
    <Surface
      key={`${x} ${y} ${name}`}
      ref={attach}
      open={isOpen}
      onExited={() => setAsked(null)}
      origin="top left"
      {...transientSurface("menu")}
      role="menu"
      aria-label={t("merged.menuOf", { branch: name })}
      data-testid="git-branch-menu"
      className={cn("fixed z-50 flex w-66 flex-col", menuSurface("app"))}
      style={{ left: x, top: y }}
    >
      {branch === null ? null : canSwitch(branch) ? item(t("switch"), null, "git-menu-switch", () => onSwitch(branch)) : item(t("switch"), t("menuElsewhere"), "git-menu-switch", null)}
      {branch === null || hasLanded ? null : item(t("mergeAsk.go"), t("merged.menuInto"), "git-menu-merge", () => onMerge(branch))}
      {start === null ? null : item(t("newBranchAsks"), t("menuFrom"), "git-menu-new-branch", () => onNewBranch(start))}
      {rename === null ? null : item(t("menuRename"), rename.isOpenElsewhere ? t("menuElsewhere") : null, "git-menu-rename", rename.isOpenElsewhere ? null : () => onRename(rename.branch))}
      {hash === null ? null : item(t("menuCopyHash"), hash.slice(0, SHOWN), "git-menu-copy-hash", () => onCopyHash(hash))}
    </Surface>
  );
}
