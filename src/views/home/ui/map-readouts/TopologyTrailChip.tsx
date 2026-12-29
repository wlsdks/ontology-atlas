import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { History } from "lucide-react";
import { useEscapeLayer } from "@/shared/lib/overlays/escape-layers";
import { placeAnchoredPopover } from "@/shared/lib/overlays/anchored-popover";
import { ChromeSegment } from "@/shared/ui/controls/chrome-group";
import { focusWithoutTooltip } from "@/shared/ui/hints/tooltip";

import {
  CompactCopyButton,
  Surface,
  OntologyMapKindGlyph,
  controlClass,
} from "@/shared/ui";
import {
  trailStepCaptionText,
  type FootprintTrailEntry,
  type TrailStepCaption,
} from "../../lib/trail/footprint-trail";
import { holdFor } from "@/shared/lib/scheduling/delays";

export interface TopologyTrailChipLabels {
  heading: string;
  currentLabel: string;
  stepsAgoLabel: (count: number) => string;
  rowAriaLabel: (title: string) => string;
  stepUnrelatedLabel: string;
  copyLabel: string;
  copyAriaLabel: string;
  copyCopiedAriaLabel: string;
  clearLabel: string;
  clearConfirmLabel: string;
}

const CLEAR_CONFIRM_RESET_MS = 4000;

const TRAIL_POPOVER_WIDTH = 248;
const TRAIL_POPOVER_GAP = 8;

/** Where the open list hangs from: the chip, or the View segment whose menu opened it. */
export type TrailOpener = "chip" | "view";

export interface TopologyTrailChipProps {
  label: string;
  /** What the history is, under the pointer and on focus. */
  hint: string;
  opener: TrailOpener | null;
  onOpenerChange: (next: TrailOpener | null) => void;
  /** The View segment: the list hangs from it when its menu opened the list, or when the chip has folded away. */
  viewSegmentRef: RefObject<HTMLElement | null>;
  /**
   * Oldest to newest; the popover reverses it so recent targets land on the first screen, like
   * every time-ordered list in the app.
   */
  entries: readonly FootprintTrailEntry[];
  stepCaptions: readonly (TrailStepCaption | null)[];
  currentId: string | null;
  labels: TopologyTrailChipLabels;
  onFocusEntry: (id: string) => void;
  onCopyPacket: () => void;
  copied: boolean;
  onClear: () => void;
  /**
   * The trail lens: the map dims relations and everything unvisited while the popover is open.
   * Its lifetime is exactly the popover's, with no mode or URL state.
   */
  onLensChange?: (active: boolean) => void;
  onHoverEntry?: (id: string | null) => void;
}

/**
 * The History chip: a mini timeline popover, newest on top with relative-step captions, like
 * every time-ordered list in the app. It is the first piece the toolbar folds (`use-toolbar-fold.ts`),
 * and the View menu opens the same list. A self-closing anchored popover owning its own Escape, so the
 * global Esc ladder does not fire twice.
 */
export function TopologyTrailChip({
  label,
  hint,
  opener,
  onOpenerChange,
  viewSegmentRef,
  entries,
  stepCaptions,
  currentId,
  labels,
  onFocusEntry,
  onCopyPacket,
  copied,
  onClear,
  onLensChange,
  onHoverEntry,
}: TopologyTrailChipProps) {
  const open = opener !== null;
  // A session trail is not in the URL and cannot be rebuilt, so Clear arms first and the second press discards.
  const [clearArmed, setClearArmed] = useState(false);
  // Set on open against the toolbar box, which already keeps clear of INDEX and the detail panel.
  const [place, setPlace] = useState<{ left: number; top: number; originX: number } | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  // Only the render is reversed; model and packet stay chronological for machine replay.
  const recentFirstEntries = useMemo(
    () =>
      entries
        .map((entry, i) => ({ entry, caption: stepCaptions[i] ?? null, oldest: i === 0 }))
        .reverse(),
    [entries, stepCaptions],
  );

  const newestIsCurrent = recentFirstEntries[0]?.entry.id === currentId;
  const anyReason = recentFirstEntries.some(({ caption, oldest }) => !oldest && trailStepCaptionText(caption, labels.stepUnrelatedLabel) !== "");

  const anchorOf = useCallback(() => {
    const chip = triggerRef.current;
    return opener === "chip" && chip && chip.offsetWidth > 0 ? chip : viewSegmentRef.current;
  }, [opener, viewSegmentRef]);

  const close = useCallback((returnFocus: boolean) => {
    onOpenerChange(null);
    setClearArmed(false);
    if (returnFocus) focusWithoutTooltip(anchorOf());
  }, [anchorOf, onOpenerChange]);

  useLayoutEffect(() => {
    if (!open) return;
    const toolbar = rootRef.current?.closest<HTMLElement>("[data-popover-boundary]");
    if (!toolbar) return;
    const hang = () => {
      const trigger = anchorOf()?.getBoundingClientRect();
      if (!trigger) return;
      const boundary = toolbar.getBoundingClientRect();
      const placed = placeAnchoredPopover({ trigger, boundary, width: TRAIL_POPOVER_WIDTH, inset: 0, gap: TRAIL_POPOVER_GAP });
      setPlace({ left: placed.left - boundary.left, top: placed.top - boundary.top, originX: placed.originX });
    };
    hang();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(hang);
    observer.observe(toolbar);
    return () => observer.disconnect();
  }, [open, anchorOf]);

  // Off on unmount too, or the map freezes dimmed.
  useEffect(() => {
    onLensChange?.(open);
    if (!open) {
      onHoverEntry?.(null);
      return;
    }
    return () => {
      onLensChange?.(false);
      onHoverEntry?.(null);
    };
  }, [open, onLensChange, onHoverEntry]);

  useEffect(() => {
    if (!clearArmed) return;
    const timer = holdFor(() => setClearArmed(false), CLEAR_CONFIRM_RESET_MS);
    return () => timer();
  }, [clearArmed]);

  const handleClearPress = useCallback(() => {
    if (!clearArmed) {
      setClearArmed(true);
      return;
    }
    setClearArmed(false);
    onClear();
  }, [clearArmed, onClear]);

  useEscapeLayer({ open, onEscape: () => close(true) });
  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) close(false);
    };
    // The View segment opens its own menu in the same place, from the keyboard too.
    const view = viewSegmentRef.current;
    const handleViewPress = () => close(false);
    document.addEventListener("mousedown", handlePointerDown);
    view?.addEventListener("click", handleViewPress);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      view?.removeEventListener("click", handleViewPress);
    };
  }, [open, close, viewSegmentRef]);

  return (
    <div
      ref={rootRef}
      // No box of its own: the list hangs from the toolbar, so it opens where the chip has folded away.
      className="contents"
      data-testid="topology-trail-chip"
      // The toolbar reads this (`has-[[data-lane-popover=open]]`) to rise above INDEX.
      data-lane-popover={open ? "open" : undefined}
    >
      <ChromeSegment
        ref={triggerRef}
        className="topology-chrome-in pointer-events-auto shrink-0 tabular-nums group-data-[toolbar-folded~=history-chip]/map-toolbar:hidden"
        icon={<History aria-hidden />}
        active={opener === "chip"}
        onClick={() => (open ? close(false) : onOpenerChange("chip"))}
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={label}
        title={hint}
        data-testid="topology-trail-chip-trigger"
      >
        <span className="group-data-[toolbar-folded~=history-word]/map-toolbar:hidden">{label}</span>
        <span className="hidden group-data-[toolbar-folded~=history-word]/map-toolbar:inline">{entries.length}</span>
      </ChromeSegment>
      <Surface
        open={open}
        origin={place ? `${place.originX}px top` : "top left"}
        style={place ? { left: place.left, top: place.top } : undefined}
        role="group"
        aria-label={labels.heading}
        data-testid="topology-trail-chip-popover"
        className="pointer-events-auto absolute z-30 w-[248px] rounded-card border border-[color:var(--topology-floating-panel-border)] bg-[color:var(--topology-floating-panel-surface)] shadow-[var(--topology-floating-panel-shadow)]"
      >
          <div className="flex items-center justify-between gap-2 border-b border-[color:var(--topology-floating-panel-divider)] px-3 py-2 font-mono text-caption uppercase tracking-[var(--tracking-caps-14)] text-[color:var(--color-text-quaternary)]">
            <span className="min-w-0 flex-1 truncate">{labels.heading}</span>
          </div>
          <ol className="flex max-h-[280px] flex-col overflow-y-auto px-3 py-2.5">
            {recentFirstEntries.map(({ entry, caption, oldest }, stepsBack) => {
              const isCurrent = entry.id === currentId;
              // Counted in steps on every row: no visit keeps its time. Standing on none of them, the newest is one step back.
              const stepLabel =
                stepsBack === 0 && isCurrent ? labels.currentLabel : labels.stepsAgoLabel(newestIsCurrent ? stepsBack : stepsBack + 1);
              return (
                <li
                  key={entry.id}
                  onMouseEnter={() => onHoverEntry?.(entry.id)}
                  onMouseLeave={() => onHoverEntry?.(null)}
                  onFocus={() => onHoverEntry?.(entry.id)}
                  onBlur={() => onHoverEntry?.(null)}
                  // One height for every row: the 28px name line, and the reason's line under it when any
                  // step has one. The mark stands on the name's line either way.
                  className={`flex shrink-0 items-stretch gap-2 ${anyReason ? "h-[42px]" : "h-7"}`}
                >
                  <span className="relative flex w-4 shrink-0 flex-col items-center">
                    <span
                      aria-hidden
                      className={`w-px shrink-0 ${isCurrent ? "h-[7px]" : "h-[5.5px]"} ${stepsBack === 0 ? "bg-transparent" : "bg-[color:var(--color-divider)]"}`}
                    />
                    {isCurrent ? (
                      <span
                        aria-hidden
                        data-testid="topology-trail-current-dot"
                        className="my-0.5 h-2.5 w-2.5 shrink-0 rounded-full bg-[color:var(--color-indigo-accent)]"
                      />
                    ) : (
                      <OntologyMapKindGlyph kind={entry.kind} size={13} className="my-0.5 shrink-0" />
                    )}
                    <span
                      aria-hidden
                      className={`w-px flex-1 ${stepsBack === recentFirstEntries.length - 1 ? "bg-transparent" : "bg-[color:var(--color-divider)]"}`}
                    />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="flex h-7 min-w-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onFocusEntry(entry.id);
                        close(false);
                      }}
                      aria-label={labels.rowAriaLabel(entry.title)}
                      aria-current={isCurrent ? "true" : undefined}
                      data-testid="topology-trail-row"
                      className={controlClass({ shape: "row", size: "sm", tone: "secondary", className: "min-w-0 flex-1 truncate hover:bg-[color:var(--color-overlay-1)] hover:text-[color:var(--color-text-primary)]" })}
                    >
                      {entry.title}
                    </button>
                    {/* Outside the button, whose aria-label would swallow it, so screen readers
                       still read the distance; only the current row is indigo. */}
                    <span
                      data-testid="topology-trail-step-label"
                      className={`shrink-0 font-mono text-caption tabular-nums ${
                        stepsBack === 0 && isCurrent
                          ? "text-[color:var(--color-indigo-accent)]"
                          : "text-[color:var(--color-text-quaternary)]"
                      }`}
                    >
                      {stepLabel}
                    </span>
                    </span>
                    {/* How this step follows the last: relation word plus `relation_notes`.
                       Outside the button so the aria-label stays the destination. */}
                    {(() => {
                      const text = oldest ? "" : trailStepCaptionText(caption, labels.stepUnrelatedLabel);
                      return anyReason ? (
                        <span
                          data-testid="topology-trail-step-link"
                          title={text || undefined}
                          className="min-h-[var(--leading-caption)] truncate px-2 text-caption leading-caption text-[color:var(--color-text-quaternary)]"
                        >
                          {text}
                        </span>
                      ) : null;
                    })()}
                  </span>
                </li>
              );
            })}
          </ol>
          <div className="flex items-center justify-between gap-2 border-t border-[color:var(--topology-floating-panel-divider)] px-2 py-1.5">
            <CompactCopyButton
              data-testid="topology-trail-copy-packet"
              copied={copied}
              label={labels.copyLabel}
              ariaLabel={copied ? labels.copyCopiedAriaLabel : labels.copyAriaLabel}
              onClick={onCopyPacket}
              className="min-h-0 py-1"
            />
            <button
              type="button"
              onClick={handleClearPress}
              data-testid="topology-trail-clear-footer"
              className={controlClass({
                shape: "segment",
                tone: clearArmed ? "strong" : "muted",
                className: clearArmed ? undefined : "hover:text-[color:var(--color-text-primary)]",
              })}
            >
              {clearArmed ? labels.clearConfirmLabel : labels.clearLabel}
            </button>
          </div>
      </Surface>
    </div>
  );
}
