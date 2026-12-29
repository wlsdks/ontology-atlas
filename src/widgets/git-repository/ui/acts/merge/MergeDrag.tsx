import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "use-intl";

import type { MergeCounts } from "@/shared/contract/branch-acts";
import { countForMerge } from "@/shared/lib/git/repository/branch-acts";
import { cn } from "@/shared/lib/cn";
import { useEscapeLayer } from "@/shared/lib/overlays/escape-layers";
import { holdFor } from "@/shared/lib/scheduling/delays";

import type { ActWait } from "../../../model/branch-acts";
import { branchTrees } from "../../../model/tree/branch-tree";
import type { MergeSource } from "../../../model/use-merge";
import { BRANCH_INK } from "../../branch-ink";
import { INK } from "../../side/side-class";
import { HereMark } from "../../side/side-marks";
import { SideName } from "../../side/SideName";

/** A press that moves less than this is a press. */
const SLACK = 5;
/** From the pointer to the plate, and from the plate to the edge of the window. */
const PLATE = { right: 16, down: 20, edge: 8 };

const LIFTED = "data-merge-lifted";
/** On the page while a branch is dragged; `ListLine` steps back under it. No list is drawn again. */
const DRAGGING = "data-merge-drag";

interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

interface Lifted {
  source: MergeSource;
  /** Where the checked-out branch takes it. */
  target: Box;
  /** Where the names of that place start, from its left edge. */
  nameAt: number;
}

const BAND_HEIGHT = 64;
/** The search row over a list, so that no line under it is cut. */
const SEARCH_HEIGHT = 52;
/** In a list, right of its two lines. */
const NAME_IN_LIST = 66;
/** From the mark before a name to the name. */
const MARK_BEFORE = 29;
const holds = ({ top, left, width, height }: Box, x: number, y: number) => x >= left && x < left + width && y >= top && y < top + height;

type Against = NonNullable<MergeCounts["against"]>["kind"];
type Said = "alreadyIn" | "unfinished" | "onNoBranch" | "noCommit" | "branchGone" | "locked" | "foundAside";
/** What stands against any merge of a branch, in one short line of the band; the window has the whole sentence. */
const SAYS: Partial<Record<Against, Said>> = {
  "already-in": "alreadyIn",
  unfinished: "unfinished",
  "on-no-branch": "onNoBranch",
  "no-commit": "noCommit",
  "branch-gone": "branchGone",
  locked: "locked",
  "found-aside": "foundAside",
};

/** Where a dragged branch is dropped: the sidebar's band, or its like over the list where the sidebar is folded. */
function targetIn(page: HTMLElement, row: HTMLElement): Omit<Lifted, "source"> | null {
  const band = page.querySelector('[data-testid="git-band"]');
  const over = band ?? row.closest("[data-git-list]");
  if (over === null) return null;
  const { top, left, width } = over.getBoundingClientRect();
  const name = band?.querySelector("[data-side-name]")?.getBoundingClientRect().left;
  return { target: { top, left, width, height: band ? BAND_HEIGHT : SEARCH_HEIGHT }, nameAt: name === undefined ? NAME_IN_LIST : name - left };
}

/**
 * Dragging a branch onto the checked-out one. The lists only step back by an attribute on `page`: what moves is
 * drawn here. A drop asks; nothing is merged by it.
 */
export function MergeDrag({ page, vaultPath, mine, sourceOf, waits, onDrop }: {
  page: RefObject<HTMLElement | null>;
  vaultPath: string;
  mine: { name: string; isCommit: boolean };
  /** The branch a row of the sidebar or of the tree stands for; `null` for any other row. */
  sourceOf: (row: HTMLElement) => MergeSource | null;
  /** Why nothing can be merged now, whatever the branch. */
  waits: ActWait | null;
  onDrop: (source: MergeSource, counts: MergeCounts | null) => void;
}) {
  const t = useTranslations("atlasGit.act.mergeAsk");
  const [{ hues }] = branchTrees.use(vaultPath);
  const [lifted, setLifted] = useState<Lifted | null>(null);
  const [counts, setCounts] = useState<MergeCounts | null>(null);
  const [isOver, setOver] = useState(false);
  const plate = useRef<HTMLDivElement>(null);
  const pointer = useRef({ x: 0, y: 0 });
  /** The drag whose count is waited for. */
  const latest = useRef<Lifted | null>(null);
  /** Ends the drag under way with nothing done. */
  const end = useRef(() => {});
  useEscapeLayer({ open: lifted !== null, onEscape: () => end.current() });

  const follow = () => {
    const box = plate.current;
    if (!box) return;
    const { x, y } = pointer.current;
    const left = Math.max(PLATE.edge, Math.min(x + PLATE.right, window.innerWidth - box.offsetWidth - PLATE.edge));
    const top = Math.min(y + PLATE.down, window.innerHeight - box.offsetHeight - PLATE.edge);
    box.style.transform = `translate(${left}px, ${top}px)`;
  };
  // Its words came, so it has another width.
  useLayoutEffect(follow, [lifted, counts]);

  const lift = useEffectEvent((row: HTMLElement): Lifted | null => {
    const source = sourceOf(row);
    const target = page.current && source ? targetIn(page.current, row) : null;
    if (!page.current || !source || !target) return null;
    const next = { source, ...target };
    latest.current = next;
    page.current.setAttribute(DRAGGING, "");
    row.setAttribute(LIFTED, "");
    setCounts(null);
    setOver(false);
    setLifted(next);
    void countForMerge(vaultPath, source.from).then((counted) => {
      if (counted.kind === "ok" && latest.current === next) setCounts(counted.value);
    });
    return next;
  });
  const drop = useEffectEvent((source: MergeSource) => onDrop(source, counts));

  useEffect(() => {
    const root = page.current;
    if (!root) return undefined;
    const listening = new AbortController();
    const { signal } = listening;
    /** A press that may become a drag, or is one; `isSpent` once it was left with the button still held. */
    let press: { row: HTMLElement; x: number; y: number; held: Lifted | null; isSpent: boolean } | null = null;

    const settle = () => {
      root.removeAttribute(DRAGGING);
      press?.row.removeAttribute(LIFTED);
      setLifted(null);
    };
    const leave = () => {
      if (!press) return;
      if (press.held === null) press = null;
      else if (!press.isSpent) {
        settle();
        press.isSpent = true;
      }
    };
    /** The press that ends a drag is no press on what lies under it. */
    const swallowClick = () => {
      const swallowing = new AbortController();
      window.addEventListener("click", (event) => (event.preventDefault(), event.stopPropagation()), { capture: true, signal: swallowing.signal });
      holdFor(() => swallowing.abort(), 0);
    };
    root.addEventListener("pointerdown", (event) => {
      press = null;
      if (event.button !== 0 || event.ctrlKey || event.pointerType === "touch") return;
      const row = (event.target as Element).closest<HTMLElement>("[data-side], [data-branch]");
      if (row) press = { row, x: event.clientX, y: event.clientY, held: null, isSpent: false };
    }, { signal });
    window.addEventListener("pointermove", (event) => {
      if (!press || press.isSpent) return;
      const { clientX: x, clientY: y } = event;
      if (press.held === null) {
        if (Math.hypot(x - press.x, y - press.y) < SLACK) return;
        pointer.current = { x, y };
        press.held = lift(press.row);
        if (press.held === null) press = null;
        return;
      }
      // The button was let go where the page could not hear it, or the pointer is out of the window.
      if (event.buttons === 0 || x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) return leave();
      pointer.current = { x, y };
      follow();
      setOver(holds(press.held.target, x, y));
    }, { signal });
    window.addEventListener("pointerup", (event) => {
      if (!press) return;
      const { held, isSpent } = press;
      if (held !== null) {
        swallowClick();
        if (!isSpent) {
          settle();
          if (holds(held.target, event.clientX, event.clientY)) drop(held.source);
        }
      }
      press = null;
    }, { signal });
    end.current = leave;
    for (const lost of ["pointercancel", "blur"]) window.addEventListener(lost, leave, { signal });
    document.documentElement.addEventListener("pointerleave", leave, { signal });
    return () => {
      leave();
      listening.abort();
    };
  }, [page]);

  if (lifted === null) return null;
  const { source, target, nameAt } = lifted;
  const why = waits ?? (counts?.against ? (SAYS[counts.against.kind] ?? "other") : null);
  const against = why === null ? null : t(`band.${why}`);
  return createPortal(
    <div data-testid="git-merge-drag" className="fixed inset-0 z-50 cursor-grabbing select-none">
      <div
        data-testid="git-merge-target"
        data-over={isOver ? "" : undefined}
        style={target}
        className={cn(
          "git-fade-in absolute bg-[color:var(--color-canvas)]",
          "before:absolute before:inset-0 before:transition-colors before:duration-(--motion-fast)",
          against === null ? "before:bg-[color:var(--color-indigo-accent-a32)]" : "before:bg-[color:var(--color-indigo-accent-a12)]",
          against === null && isOver && "before:shadow-[inset_0_0_0_2px_var(--color-indigo-accent)]",
        )}
      >
        <span aria-hidden style={{ left: nameAt - MARK_BEFORE }} className={cn("absolute flex", target.height === BAND_HEIGHT ? "top-3.5" : "top-2.25")}><HereMark /></span>
        <div style={{ paddingLeft: nameAt }} className={cn("relative flex min-w-0 flex-col pr-4", target.height === BAND_HEIGHT ? "pt-2.75" : "pt-1.5")}>
          <SideName name={mine.name} hasPrefix={!mine.isCommit} prefixInk={INK.plain} className={cn("text-body-lg font-[var(--font-weight-strong)]", INK.strong)} />
          <span role="status" data-testid="git-merge-says" title={against ?? undefined} className={cn("truncate text-label", against === null ? INK.plain : INK.strong)}>{against ?? t("drop")}</span>
        </div>
      </div>
      <div ref={plate} data-testid="git-merge-plate" className="absolute top-0 left-0 flex max-w-80 gap-2.5 rounded-card border border-[color:var(--color-border-strong)] bg-[color:var(--color-elevated)] py-2 pr-3 pl-2.75 text-body leading-body will-change-transform">
        <svg aria-hidden width={9} height={9} className={cn("mt-1.5 shrink-0", BRANCH_INK[hues.get(source.name) ?? "trunk"])}>
          <circle cx={4.5} cy={4.5} r={3.75} fill="none" stroke="currentColor" strokeWidth={1.5} />
        </svg>
        <div className="min-w-0">
          <p className={cn("wrap-anywhere font-[var(--font-weight-emphasis)]", INK.strong)}>{source.name}</p>
          {counts?.commits ? <p className={INK.plain}>{t("commits", { count: counts.commits })}</p> : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}
