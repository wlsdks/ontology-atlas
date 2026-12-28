import {
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/shared/lib/cn";
import { CONTROL_DISABLED_CLASS, CONTROL_PRESS_TRAVEL, CONTROL_TRANSITION } from "@/shared/ui/control-class";
import { EXIT_WINDOW_MS, usePanelPresence } from "@/shared/lib/render-timing/use-presence";
import { usePrefersReducedMotion } from "@/shared/lib/render-timing/use-prefers-reduced-motion";
import { MOTION } from "@/shared/motion/tokens";
import {
  listboxBottomIsHidden,
  listboxGrowth,
  listboxLeft,
  listboxTopIsHidden,
  type ListboxGrowth,
} from "./select-growth";
import { transientSurface } from "@/shared/ui/surfaces/transient-surface";
import { afterRest, type CancelDelay } from "@/shared/lib/scheduling/delays";

export interface SelectOption {
  value: string;
  label: string;
  description?: string;
  /** The id of the `SelectGroup` this option stands under; options of one group are adjacent. */
  group?: string;
  /** A small dot after the label, and the words it stands for. */
  marked?: string;
  /** Reachable by arrow so its description can be read, never picked. */
  disabled?: boolean;
}

/** A heading over adjacent options, named to assistive technology as their group. */
export interface SelectGroup {
  id: string;
  label: string;
  description?: string;
}

/** One rendered run of adjacent options: under a heading, or bare when the options carry no group. */
interface OptionRun {
  group: SelectGroup | null;
  entries: Array<{ option: SelectOption; index: number }>;
}

function optionRuns(options: readonly SelectOption[], groups: readonly SelectGroup[]): OptionRun[] {
  const runs: OptionRun[] = [];
  options.forEach((option, index) => {
    const group = groups.find((candidate) => candidate.id === option.group) ?? null;
    const last = runs.at(-1);
    if (last && last.group === group) last.entries.push({ option, index });
    else runs.push({ group, entries: [{ option, index }] });
  });
  return runs;
}

/** Every measured line of the list: each option and each group heading, in order. */
const LIST_ROW_SELECTOR = "[data-select-row]";

export interface SelectProps {
  value: string;
  onChange: (value: string) => void;
  /**
   * Runs once a picked list has gone. A pick that moves the rows under the list (an editor that
   * closes) waits for this, so the fading list never lies over rows that are moving.
   */
  afterPick?: (value: string) => void;
  options: SelectOption[];
  /** Headings for options that name a `group`; without it the list is flat. */
  groups?: readonly SelectGroup[];
  /** One line under the options about the value that holds now; read out with the trigger. */
  note?: string;
  placeholder?: string;
  ariaLabel?: string;
  ariaLabelledby?: string;
  /**
   * Id of the line saying what this value goes on to do; without it a screen reader hears only
   * the label.
   */
  ariaDescribedby?: string;
  disabled?: boolean;
  /** Trigger height: `lg` 40px by default, `md` 32px for dense forms, `sm` 28px in a chip row. */
  size?: "sm" | "md" | "lg";
  /**
   * Draws the trigger as text with a chevron, no border or fill until hover, for a picker in a
   * row of icon buttons. The list is the same.
   */
  quiet?: boolean;
  /**
   * What the trigger says in place of the value, where the value is read beside it: the trigger is then as
   * wide as these words and in a quieter ink.
   */
  says?: string;
  /** Stands before the value, as the mark of whose value it is. */
  icon?: ReactNode;
  /** The list opens: what it names may be asked for now, and stands in it once it came. */
  onOpen?: () => void;
  className?: string;
  id?: string;
  "data-testid"?: string;
}

/** A trigger's height and the type that height sets, one pair per size. */
export const SELECT_SIZE_CLASS = {
  sm: "h-[var(--control-h-sm)] text-body",
  md: "h-[var(--control-h-md)] text-body",
  lg: "h-[var(--control-h-lg)] text-body-lg",
} as const;

/** `.select-listbox[data-state="picked"]` fades over `--motion-fast`; the list stays mounted that long. */
const PICK_EXIT_MS = MOTION.fast.duration * 1000;
const ANCHOR_GAP = 4;
const VIEWPORT_PAD = 8;
/**
 * "Enough room" for the flip decision only, never a height cap: the caps are the row and space
 * rules in `select-growth.ts`.
 */
const PREFERRED_SPACE = 264;

type Anchor = {
  left: number;
  width: number;
  top: number | null;
  bottom: number | null;
  availableHeight: number;
  placement: "below" | "above";
  /** Captured with the trigger: local coordinates follow a dialog's entry translation. */
  dialogOrigin: { left: number; top: number; bottom: number } | null;
};

/**
 * Flips above when below is tight and above is roomier. Height is not decided here: it depends
 * on rendered row heights (`readGrowth`).
 */
function measureAnchor(trigger: HTMLElement): Anchor {
  const rect = trigger.getBoundingClientRect();
  const viewportHeight = window.innerHeight || 0;
  const spaceBelow = viewportHeight - rect.bottom - ANCHOR_GAP - VIEWPORT_PAD;
  const spaceAbove = rect.top - ANCHOR_GAP - VIEWPORT_PAD;
  const flip = spaceBelow < PREFERRED_SPACE && spaceAbove > spaceBelow;
  const dialog = trigger.closest<HTMLElement>('[role="dialog"],[role="alertdialog"]');
  const bounds = dialog?.getBoundingClientRect();
  const dialogOrigin = dialog && bounds ? {
    left: bounds.left + dialog.clientLeft - dialog.scrollLeft,
    top: bounds.top + dialog.clientTop - dialog.scrollTop,
    bottom: viewportHeight - bounds.bottom + (dialog.offsetHeight - dialog.clientHeight - dialog.clientTop) + dialog.scrollTop,
  } : null;
  return {
    left: rect.left,
    width: rect.width,
    top: flip ? null : rect.bottom + ANCHOR_GAP,
    bottom: flip ? viewportHeight - rect.top + ANCHOR_GAP : null,
    availableHeight: Math.max(0, flip ? spaceAbove : spaceBelow),
    placement: flip ? "above" : "below",
    dialogOrigin,
  };
}

function readGrowth(list: HTMLUListElement, availableHeight: number): ListboxGrowth | null {
  const style = window.getComputedStyle(list);
  const px = (value: string) => Number.parseFloat(value) || 0;
  return listboxGrowth({
    rowHeights: Array.from(list.querySelectorAll(LIST_ROW_SELECTOR), (row) => row.getBoundingClientRect().height),
    paddingBlock: px(style.paddingTop) + px(style.paddingBottom),
    borderBlock: px(style.borderTopWidth) + px(style.borderBottomWidth),
    availableHeight,
  });
}

/**
 * The app's dark Select: a trigger plus a portalled listbox, because a native `<select>` raises
 * the grey macOS dropdown. The list is portalled so an `overflow: hidden` ancestor
 * (`.ai-row-disclosure`, which needs it for its height transition) cannot clip it.
 */
export function Select({
  value,
  onChange,
  afterPick,
  options,
  groups = [],
  note,
  placeholder,
  ariaLabel,
  ariaLabelledby,
  ariaDescribedby,
  disabled = false,
  size = "lg",
  quiet = false,
  says,
  icon,
  onOpen,
  className,
  id,
  "data-testid": dataTestid,
}: SelectProps) {
  const reactId = useId();
  const baseId = id ?? reactId;
  const listboxId = `${baseId}-listbox`;
  const optionDomId = (index: number) => `${baseId}-opt-${index}`;

  const [open, setOpen] = useState(false);
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const [growth, setGrowth] = useState<ListboxGrowth | null>(null);
  // `null` means the trigger's edge; remeasured before paint on every open.
  const [listLeft, setListLeft] = useState<number | null>(null);
  const [hiddenEdges, setHiddenEdges] = useState<{ top: boolean; bottom: boolean }>({
    top: false,
    bottom: false,
  });
  /* A picked list leaves on an opacity-only fade; under reduced motion it goes in the pick's frame. */
  const [picked, setPicked] = useState(false);
  const reducedMotion = usePrefersReducedMotion();
  const pickExitMs = reducedMotion ? 0 : PICK_EXIT_MS;
  const { mounted, exiting } = usePanelPresence(open, picked ? pickExitMs : EXIT_WINDOW_MS);
  const pickedValueRef = useRef<string | null>(null);
  const runAfterPick = useEffectEvent((pickedValue: string) => afterPick?.(pickedValue));
  useEffect(() => {
    if (mounted || pickedValueRef.current === null) return;
    const pickedValue = pickedValueRef.current;
    pickedValueRef.current = null;
    runAfterPick(pickedValue);
  }, [mounted]);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);
  const typeaheadRef = useRef<{ query: string; timer: CancelDelay | null }>({ query: "", timer: null });

  const selectedIndex = options.findIndex((o) => o.value === value);
  const selected = selectedIndex >= 0 ? options[selectedIndex] : undefined;

  const openList = useCallback(() => {
    if (disabled) return;
    triggerRef.current?.focus({ preventScroll: true });
    setPortalTarget(triggerRef.current?.closest<HTMLElement>('[role="dialog"],[role="alertdialog"]') ?? null);
    setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0);
    // Measured on open, not after mount, which would draw one frame at (0,0) and jump.
    if (triggerRef.current) setAnchor(measureAnchor(triggerRef.current));
    pickedValueRef.current = null;
    setPicked(false);
    setOpen(true);
    onOpen?.();
  }, [disabled, onOpen, selectedIndex]);

  const closeList = useCallback(
    (focusTrigger = true) => {
      setOpen(false);
      if (focusTrigger) triggerRef.current?.focus();
    },
    [],
  );

  const commit = useCallback(
    (index: number) => {
      const option = options[index];
      if (!option || option.disabled) return;
      setPicked(true);
      onChange(option.value);
      closeList();
      // A closed trigger's typeahead picks with no list on screen, so nothing is left to wait for.
      if (mounted) pickedValueRef.current = option.value;
      else afterPick?.(option.value);
    },
    [options, onChange, closeList, mounted, afterPick],
  );

  // Closes without refocusing the trigger, since the pressed target takes focus. The list is
  // portalled, so `rootRef` alone would count it as outside and close it before the click lands.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (rootRef.current?.contains(target)) return;
      if (listRef.current?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  // A portal does not inherit ancestor scrolling, so the list follows the trigger.
  useEffect(() => {
    if (!open) return;
    const reanchor = () => {
      if (triggerRef.current) setAnchor(measureAnchor(triggerRef.current));
    };
    window.addEventListener("scroll", reanchor, true);
    window.addEventListener("resize", reanchor);
    return () => {
      window.removeEventListener("scroll", reanchor, true);
      window.removeEventListener("resize", reanchor);
    };
  }, [open]);

  // A new option count changes the list height, so the flip is decided again.
  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    setAnchor(measureAnchor(triggerRef.current));
  }, [open, options.length]);

  /** Runs before paint so a wrong height is never visible for a frame. */
  useLayoutEffect(() => {
    if (!mounted || !anchor) return;
    const list = listRef.current;
    if (!list) return;
    const remeasure = () => {
      // The list's own width, known only once rows render, decides whether it still fits right.
      const left = listboxLeft({
        triggerLeft: anchor.left,
        listWidth: list.getBoundingClientRect().width,
        viewportWidth: window.innerWidth || 0,
        pad: VIEWPORT_PAD,
      });
      setListLeft((current) => (current === left ? current : left));
      const next = readGrowth(list, anchor.availableHeight);
      setGrowth((current) =>
        current &&
        next &&
        current.height === next.height &&
        current.rows === next.rows &&
        current.overflowing === next.overflowing &&
        current.cappedBy === next.cappedBy
          ? current
          : next,
      );
    };
    remeasure();
    // Rows still grow after this (a late web font); measuring once would turn that growth into
    // scroll and switch the edge affordance on falsely.
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(remeasure);
    observer.observe(list);
    for (const row of list.querySelectorAll(LIST_ROW_SELECTOR)) observer.observe(row);
    return () => observer.disconnect();
  }, [mounted, anchor, options]);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!open || !list || !growth) {
      setHiddenEdges({ top: false, bottom: false });
      return;
    }
    const read = () =>
      setHiddenEdges({
        top: listboxTopIsHidden(growth.overflowing, list.scrollTop),
        bottom: listboxBottomIsHidden(
          growth.overflowing,
          list.scrollTop,
          list.clientHeight,
          list.scrollHeight,
        ),
      });
    read();
    list.addEventListener("scroll", read, { passive: true });
    return () => list.removeEventListener("scroll", read);
  }, [open, growth, activeIndex]);

  useEffect(() => {
    if (!open) return;
    const element = listRef.current?.querySelector<HTMLElement>(`#${CSS.escape(optionDomId(activeIndex))}`);
    element?.scrollIntoView?.({ block: "nearest" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activeIndex]);

  const runTypeahead = useCallback(
    (char: string) => {
      const state = typeaheadRef.current;
      state.timer?.();
      state.query += char.toLowerCase();
      const query = state.query;
      const startFrom = query.length === 1 ? activeIndex + 1 : activeIndex;
      const n = options.length;
      for (let i = 0; i < n; i++) {
        const index = (startFrom + i) % n;
        if (options[index].label.toLowerCase().startsWith(query)) {
          setActiveIndex(index);
          if (!open) commit(index);
          break;
        }
      }
      state.timer = afterRest(() => {
        state.query = "";
        state.timer = null;
      }, 600);
    },
    [activeIndex, options, open, commit],
  );

  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (disabled) return;
    const n = options.length;

    if (!open) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openList();
        return;
      }
      if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
        runTypeahead(e.key);
      }
      return;
    }

    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setActiveIndex((i) => (n === 0 ? 0 : (i + 1) % n));
        break;
      case "ArrowUp":
        e.preventDefault();
        setActiveIndex((i) => (n === 0 ? 0 : (i - 1 + n) % n));
        break;
      case "Home":
        e.preventDefault();
        setActiveIndex(0);
        break;
      case "End":
        e.preventDefault();
        setActiveIndex(n - 1);
        break;
      case "Enter":
      case " ":
        e.preventDefault();
        commit(activeIndex);
        break;
      case "Escape":
        e.preventDefault();
        e.stopPropagation();
        closeList();
        break;
      case "Tab":
        setOpen(false);
        break;
      default:
        if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
          runTypeahead(e.key);
        }
    }
  };

  /** Fades only the covered side, and only once a cap hides something; adds no colour. */
  const edgeMask = (() => {
    const fade = "var(--leading-body)";
    if (hiddenEdges.top && hiddenEdges.bottom) {
      return `linear-gradient(to bottom, transparent 0, black ${fade}, black calc(100% - ${fade}), transparent 100%)`;
    }
    if (hiddenEdges.top) return `linear-gradient(to bottom, transparent 0, black ${fade})`;
    if (hiddenEdges.bottom) return `linear-gradient(to top, transparent 0, black ${fade})`;
    return undefined;
  })();

  const anchorStyle: CSSProperties | undefined = anchor
    ? {
        left: (listLeft ?? anchor.left) - (anchor.dialogOrigin?.left ?? 0),
        /*
         * The trigger width is a floor, not the width: a list pinned to a narrow trigger
         * truncated its choices. `VIEWPORT_PAD` caps one long item.
         */
        minWidth: anchor.width,
        maxWidth: `calc(100vw - ${VIEWPORT_PAD * 2}px)`,
        // Before rows are measured only the space cap applies.
        maxHeight: growth ? growth.height : anchor.availableHeight,
        ...(anchor.top !== null ? { top: anchor.top - (anchor.dialogOrigin?.top ?? 0) } : {}),
        ...(anchor.bottom !== null ? { bottom: anchor.bottom - (anchor.dialogOrigin?.bottom ?? 0) } : {}),
        // Without a reached cap a scrollbar would falsely say "there is more".
        overflowY: growth?.overflowing === false ? "hidden" : "auto",
        ...(edgeMask ? { maskImage: edgeMask, WebkitMaskImage: edgeMask } : {}),
        transformOrigin: anchor.placement === "above" ? "bottom" : "top",
      }
    : undefined;

  const renderOption = (option: SelectOption, index: number) => {
    const isSelected = option.value === value;
    const isActive = index === activeIndex;
    return (
      <li
        key={option.value}
        id={optionDomId(index)}
        role="option"
        aria-selected={isSelected}
        aria-disabled={option.disabled || undefined}
        data-select-row
        data-active={isActive}
        onMouseEnter={() => setActiveIndex(index)}
        onClick={() => commit(index)}
        className={cn(
          "flex items-start gap-2 rounded-chip px-2.5 py-2 text-body",
          option.disabled ? "cursor-default" : "cursor-pointer",
          isActive && "bg-[color:var(--color-indigo-a16)]",
          option.disabled
            ? "text-[color:var(--color-text-quaternary)]"
            : isActive
              ? "text-[color:var(--color-text-primary)]"
              : "text-[color:var(--color-text-secondary)]",
        )}
      >
        <span className="flex-none pt-0.5">
          {isSelected ? (
            <Check aria-hidden className="size-3.5 text-[color:var(--color-indigo-accent)]" />
          ) : (
            <span className="inline-block size-3.5" />
          )}
        </span>
        <span className="min-w-0 flex-1">
          {/* Labels never truncate: a truncated list cannot be chosen from. */}
          <span className="flex items-center gap-2 whitespace-nowrap">
            {option.label}
            {option.marked ? (
              <>
                <span aria-hidden className="size-1.5 rounded-full bg-[color:var(--color-text-secondary)]" />
                <span className="sr-only">{option.marked}</span>
              </>
            ) : null}
          </span>
          {option.description ? (
            <span className="mt-0.5 block max-w-[20rem] whitespace-normal text-label text-[color:var(--color-text-quaternary)]">
              {option.description}
            </span>
          ) : null}
        </span>
      </li>
    );
  };

  const list =
    mounted && anchor && !(exiting && picked && reducedMotion) ? (
      <ul
        ref={listRef}
        id={listboxId}
        role="listbox"
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledby}
        aria-describedby={ariaDescribedby}
        // Exiting frames leave the accessibility tree and tab order at once.
        aria-hidden={exiting || undefined}
        inert={exiting || undefined}
        data-state={exiting ? (picked ? "picked" : "closed") : "open"}
        data-placement={anchor.placement}
        // Left in the DOM so the installed-app verifier can read why the list stopped here.
        data-capped-by={growth?.cappedBy}
        data-overflowing={growth ? String(growth.overflowing) : undefined}
        data-testid={dataTestid ? `${dataTestid}-listbox` : undefined}
        style={anchorStyle}
        {...transientSurface("anchored")}
      className={cn("select-listbox z-40 rounded-panel border border-[color:var(--color-border-strong)] bg-[color:var(--color-elevated)] p-1 shadow-[var(--shadow-elevation-1)]", portalTarget ? "absolute" : "fixed")}
      >
        {optionRuns(options, groups).map((run, runIndex) =>
          run.group ? (
            <li
              key={`group:${run.group.id}`}
              role="group"
              aria-labelledby={`${baseId}-group-${runIndex}`}
              aria-describedby={run.group.description ? `${baseId}-group-${runIndex}-hint` : undefined}
              className={cn(runIndex > 0 && "mt-1 border-t border-[color:var(--color-divider)] pt-1")}
            >
              <div data-select-row className="px-2.5 pb-1 pt-1.5">
                <span id={`${baseId}-group-${runIndex}`} className="block whitespace-nowrap text-label leading-label font-[var(--font-weight-emphasis)] text-[color:var(--color-text-tertiary)]">
                  {run.group.label}
                </span>
                {run.group.description ? (
                  <span id={`${baseId}-group-${runIndex}-hint`} className="block max-w-[20rem] whitespace-normal text-label leading-label text-[color:var(--color-text-quaternary)]">
                    {run.group.description}
                  </span>
                ) : null}
              </div>
              <ul role="none">{run.entries.map(({ option, index }) => renderOption(option, index))}</ul>
            </li>
          ) : (
            run.entries.map(({ option, index }) => renderOption(option, index))
          ),
        )}
        {note ? (
          <li role="none" data-select-row className="mt-1 border-t border-[color:var(--color-divider)] px-2.5 pb-1.5 pt-2">
            <span className="block max-w-[20rem] whitespace-normal break-keep text-label leading-label text-[color:var(--color-text-tertiary)]">{note}</span>
          </li>
        ) : null}
      </ul>
    ) : null;

  const noteId = note ? `${baseId}-note` : null;
  const describedby = [ariaDescribedby, noteId].filter(Boolean).join(" ") || undefined;
  return (
    <div ref={rootRef} className={cn("relative", className)}>
      {/* The list is not on the page while it is closed, so what describes the trigger stands beside it. */}
      {noteId ? <span id={noteId} hidden>{note}</span> : null}
      <button
        ref={triggerRef}
        type="button"
        id={baseId}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledby}
        aria-describedby={describedby}
        aria-activedescendant={open ? optionDomId(activeIndex) : undefined}
        disabled={disabled}
        data-testid={dataTestid}
        data-state={open ? "open" : "closed"}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={onKeyDown}
        className={cn(
          "flex w-full items-center gap-2 rounded-chip border px-3 text-left text-[color:var(--color-text-secondary)] focus-visible:outline-hidden focus-visible:border-[color:var(--color-indigo-focus-ring)] focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)] data-[state=open]:border-[color:var(--color-indigo-a46)]",
          quiet
            ? "border-transparent bg-transparent hover:bg-[color:var(--color-overlay-1)] data-[state=open]:bg-[color:var(--color-overlay-1)]"
            : "border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)] hover:border-[color:var(--color-border-strong)]",
          // The value layer's disabled set also suppresses hover, which hand-written sets miss.
          CONTROL_TRANSITION,
          CONTROL_PRESS_TRAVEL,
          CONTROL_DISABLED_CLASS,
          SELECT_SIZE_CLASS[size],
          size === "sm" && (quiet ? "gap-1 px-1.5" : "px-2"),
        )}
      >
        {icon}
        <span
          className={cn(
            "min-w-0 flex-1 truncate",
            says !== undefined
              ? "text-[color:var(--color-text-secondary)]"
              : selected
                ? "text-[color:var(--color-text-primary)]"
                : "text-[color:var(--color-text-quaternary)]",
          )}
        >
          {says ?? (selected ? selected.label : (placeholder ?? ""))}
        </span>
        {/*
          * The chevron shares the list's exit timing (`.select-chevron`), so one input reads as
          * one event.
          */}
        <ChevronDown
          aria-hidden
          className="select-chevron size-4 flex-none text-[color:var(--color-text-quaternary)] data-[open=true]:[transform:rotate(180deg)]"
          data-open={open}
        />
      </button>

      {list && typeof document !== "undefined" ? createPortal(list, portalTarget ?? document.body) : null}
    </div>
  );
}
