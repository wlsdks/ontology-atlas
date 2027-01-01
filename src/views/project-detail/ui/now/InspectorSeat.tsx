import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useIsPresent } from "framer-motion";
import { usePrefersReducedMotion } from "@/shared/lib/render-timing/use-prefers-reduced-motion";
import { EXIT_TRANSITION, MOTION } from "@/shared/motion";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";
import { scrollerOf } from "@/shared/lib/scroller-of";
import { seatEdgeClear, seatTopInView, type LineBox } from "../../model/seat-edge";

/*
 * The seat is opaque from its first frame and grows down from its top edge, so the list under it is
 * covered, never read through a half-faded panel. The insets reach past the box to keep its shadow.
 */
const SHUT = "inset(0% -30% 100% -30%)";
const OPEN = "inset(-30% -30% -60% -30%)";

const GROW = {
  initial: { clipPath: SHUT },
  animate: { clipPath: OPEN },
  exit: { clipPath: SHUT, transition: EXIT_TRANSITION },
  transition: MOTION.base,
};

/** Reduced motion: no edge travels; the seat fades in and out where it stands. */
const FADE = {
  initial: { opacity: 0 },
  animate: { opacity: 1 },
  exit: { opacity: 0, transition: EXIT_TRANSITION },
  transition: MOTION.fast,
};

/** The exiting seat stays drawn while it leaves, but takes no input. */
function LeavingInert({ children }: { children: ReactNode }) {
  const present = useIsPresent();
  return (
    <div inert={!present} className={present ? undefined : "pointer-events-none"}>
      {children}
    </div>
  );
}

/** The height of the box `measure` is attached to, kept as it changes; null while there is none. */
function useBoxHeight<T extends HTMLElement>(): [number | null, (node: T | null) => void] {
  const [height, setHeight] = useState<number | null>(null);
  const observer = useRef<ResizeObserver | null>(null);
  const measure = useCallback((node: T | null) => {
    observer.current?.disconnect();
    observer.current = null;
    if (!node) {
      setHeight(null);
      return;
    }
    observer.current = new ResizeObserver(() => setHeight(node.offsetHeight));
    observer.current.observe(node);
  }, []);
  return [height, measure];
}

/** Screen px in one px of `column`: wide windows draw the page larger. */
const scaleOf = (column: HTMLElement) => column.getBoundingClientRect().width / column.offsetWidth || 1;

/** Every line of text in `column` outside `seat`, in px from the column's top. O(text nodes). */
function columnLines(column: HTMLElement, seat: HTMLElement): LineBox[] {
  const { top } = column.getBoundingClientRect();
  const scale = scaleOf(column);
  const lines: LineBox[] = [];
  const walker = document.createTreeWalker(column, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (seat.contains(node) || !node.textContent?.trim()) continue;
    range.selectNodeContents(node);
    for (const rect of range.getClientRects()) if (rect.height > 0) lines.push({ top: (rect.top - top) / scale, bottom: (rect.bottom - top) / scale });
  }
  return lines;
}

/** What the page shows of `column` under the title bar, in px from the column's top. */
function viewOf(column: HTMLElement, seat: HTMLElement): LineBox {
  const { top } = column.getBoundingClientRect();
  const scale = scaleOf(column);
  const scroller = scrollerOf(column)?.getBoundingClientRect() ?? { top: 0, bottom: window.innerHeight };
  const { scrollMarginTop, scrollMarginBottom } = getComputedStyle(seat);
  return { top: (scroller.top - top) / scale + (parseFloat(scrollMarginTop) || 0), bottom: (scroller.bottom - top) / scale - (parseFloat(scrollMarginBottom) || 0) };
}

function bordersOf(seat: HTMLElement): number {
  const { borderTopWidth, borderBottomWidth } = getComputedStyle(seat);
  return parseFloat(borderTopWidth) + parseFloat(borderBottomWidth);
}

/**
 * The px the seat grows past its content so its lower edge covers a line of the column whole or
 * leaves it whole: never through glyphs, never nearer the next line than the edge's air. Measured
 * again when the content or the column changes size.
 */
function useEdgeClearance(seat: HTMLElement | null, height: number | null, top: number): number {
  const [extra, setExtra] = useState(0);
  useLayoutEffect(() => {
    const column = seat?.parentElement;
    if (!seat || !column || height === null) return;
    const measure = () => {
      const edge = top + height + bordersOf(seat);
      setExtra(seatEdgeClear(edge, columnLines(column, seat)) - edge);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(column);
    return () => observer.disconnect();
  }, [seat, height, top]);
  return extra;
}

/**
 * How far down the column the seat stands. A subject the person chooses opens it where they are; one
 * that was open when they left stands where it stood. A column under the map (a narrow page) is scrolled to.
 */
function useSeatTop(seat: HTMLElement | null, subject: string | null, height: number | null, placeKey: string): number {
  const [top, setTop] = useArrivalMemory(placeKey, 0);
  const arrivedWith = useRef(subject);
  const stood = useRef(top);
  useLayoutEffect(() => {
    if (subject === arrivedWith.current) return;
    arrivedWith.current = null;
    const column = seat?.parentElement;
    if (subject === null) stood.current = 0;
    if (!seat || !column || subject === null || height === null) return;
    const view = viewOf(column, seat);
    const wanted = seatTopInView({ stood: stood.current, height: height + bordersOf(seat), columnHeight: column.offsetHeight, view });
    const placed = wanted === 0 ? 0 : seatEdgeClear(wanted, columnLines(column, seat));
    stood.current = placed;
    setTop(placed);
    if (placed + height / 2 > view.bottom) seat.scrollIntoView?.({ block: 'nearest' });
  }, [seat, subject, height, setTop]);
  return top;
}

/**
 * A panel laid over the overview's side column, which stays where it stands under it: at the column's
 * top, or where the person is once they scrolled past that (`seatTopInView`).
 * It opens by growing down from its top and closes by drawing back up, over `--motion-base` and the
 * exit clock. Another subject in the open seat fades the old one out before the new one fades in,
 * while the seat's height follows the new one, so two subjects are never legible at once and no
 * edge jumps. Its lower edge never cuts a line of the column under it. Reduced motion fades the
 * seat in place and sets its height at once.
 */
export function InspectorSeat({ subject, placeKey, children }: { subject: string | null; /** Where its place is kept for the way back. */ placeKey: string; children: ReactNode }) {
  const still = usePrefersReducedMotion();
  const [height, measure] = useBoxHeight<HTMLDivElement>();
  const [seat, setSeat] = useState<HTMLDivElement | null>(null);
  const top = useSeatTop(seat, subject, height, placeKey);
  const extra = useEdgeClearance(seat, height, top);
  return (
    <AnimatePresence initial={false}>
      {subject !== null ? (
        <motion.div
          key="seat"
          ref={setSeat}
          data-testid="project-detail-inspector-seat"
          className="absolute inset-x-0 z-10 box-content scroll-mt-[calc(var(--app-title-bar-height)+1rem)] scroll-mb-4 min-w-0 overflow-hidden rounded-panel border border-[color:var(--color-border-strong)] bg-[color:var(--color-panel)] shadow-[var(--shadow-elevation-2)] transition-[height] duration-[var(--motion-base)] ease-[var(--motion-ease)] motion-reduce:transition-none"
          style={{ top, height: height === null ? undefined : height + extra }}
          {...(still ? FADE : GROW)}
        >
          <LeavingInert>
            {/* Content-box sizing: the seat's height is its content's, the border drawn outside it. */}
            <div ref={measure}>
              <AnimatePresence initial={false} mode="wait">
                <motion.div
                  key={subject}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0, transition: EXIT_TRANSITION }}
                  transition={MOTION.fast}
                >
                  {children}
                </motion.div>
              </AnimatePresence>
            </div>
          </LeavingInert>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
