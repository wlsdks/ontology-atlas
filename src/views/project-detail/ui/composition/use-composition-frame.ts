import { useCallback, useEffect, useLayoutEffect, useMemo, useState, type RefObject } from "react";
import { TEXT_SIZE_ROOT_PERCENT, useTextSize } from "@/shared/lib/preferences/text-size";

/** The map fills the window below its top edge, down to this breath; never shorter than the floor. */
const BOTTOM_BREATH_PX = 40;
const MIN_HEIGHT_PX = 340;
/** jsdom and a frame not yet measured lay out at this size; a browser measures before the first paint. */
const UNMEASURED = { width: 960, height: 600 } as const;

function scrollingAncestorOf(node: HTMLElement): HTMLElement | null {
  for (let parent = node.parentElement; parent; parent = parent.parentElement) {
    const overflow = getComputedStyle(parent).overflowY;
    if (overflow === "auto" || overflow === "scroll") return parent;
  }
  return null;
}

/** How much CSS `zoom` above `node` enlarges it on screen (1.1 on a 2400px window); 1 when unzoomed. */
function screenScaleOf(node: HTMLElement, screenWidth: number): number {
  return node.offsetWidth > 0 ? screenWidth / node.offsetWidth : 1;
}

/** Screen pixels between the window's bottom and the frame's top with its scroller at the top. */
function screenRoomBelow(node: HTMLElement, frameTop: number): number {
  const scroller = scrollingAncestorOf(node);
  if (!scroller) return window.innerHeight - (frameTop + window.scrollY);
  const scrollerBox = scroller.getBoundingClientRect();
  const scrolledBy = scroller.scrollTop * screenScaleOf(scroller, scrollerBox.width);
  return window.innerHeight - (frameTop + scrolledBy);
}

/**
 * The composition map's box in the frame's own CSS pixels (a zoomed page draws them larger): the
 * frame's width, and the window's height below the frame's top in the page. Re-measured on resize
 * at most once per frame, never animated.
 */
export function useCompositionFrame(frameRef: RefObject<HTMLElement | null>): { width: number; height: number } {
  const [frame, setFrame] = useState<{ width: number; height: number }>(UNMEASURED);
  useLayoutEffect(() => {
    const node = frameRef.current;
    if (!node) return;
    let pending = 0;
    let lastTop = Number.NaN;
    const measure = () => {
      pending = 0;
      const box = node.getBoundingClientRect();
      if (node.offsetWidth === 0) return;
      const scale = screenScaleOf(node, box.width);
      const room = screenRoomBelow(node, box.top) / scale - BOTTOM_BREATH_PX;
      const next = { width: node.offsetWidth, height: Math.max(MIN_HEIGHT_PX, Math.round(room)) };
      setFrame((previous) => (previous.width === next.width && previous.height === next.height ? previous : next));
      // The page rises in on a transform no observer reports: measure each frame until the top holds still.
      if (box.top !== lastTop) schedule();
      lastTop = box.top;
    };
    const schedule = () => {
      if (pending === 0) pending = window.requestAnimationFrame(measure);
    };
    measure();
    // Ancestors too: a header that grows after the web font loads moves the frame down without
    // resizing it, and only the ancestors' heights change.
    const observer = new ResizeObserver(schedule);
    const scroller = scrollingAncestorOf(node);
    for (let target: HTMLElement | null = node; target && target !== scroller && target !== document.body; target = target.parentElement) {
      observer.observe(target);
    }
    window.addEventListener("resize", schedule);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", schedule);
      if (pending !== 0) window.cancelAnimationFrame(pending);
    };
  }, [frameRef]);
  return frame;
}

/** The two type steps text on the Overview is measured in. */
type CellTextSize = "body" | "label";
/** Width in pixels of `text` set in the page's font at `size`. */
type MeasureText = (text: string, size: CellTextSize) => number;

/** The two type steps; the fallback is their value at a 16px root. */
const FONT_TOKEN: Record<CellTextSize, { name: string; fallbackPx: number }> = {
  body: { name: "--text-body", fallbackPx: 13 },
  label: { name: "--text-label", fallbackPx: 11.5 },
};

function fontPx(size: CellTextSize): number {
  const token = FONT_TOKEN[size];
  if (typeof document === "undefined") return token.fallbackPx;
  const root = getComputedStyle(document.documentElement);
  const rem = Number.parseFloat(root.getPropertyValue(token.name));
  const rootPx = Number.parseFloat(root.fontSize) || 16;
  return Number.isFinite(rem) && rem > 0 ? rem * rootPx : token.fallbackPx;
}

const WIDE_GLYPH = /[\u1100-\u11ff\u3000-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/;

/** Without a canvas (jsdom), a CJK character counts one em and any other 0.55 em. */
function estimateWidth(text: string, size: CellTextSize): number {
  let ems = 0;
  for (const character of text) ems += WIDE_GLYPH.test(character) ? 1 : 0.55;
  return ems * FONT_TOKEN[size].fallbackPx;
}

/** Widths already measured, per canvas font: a name is measured once per font, not once per layout. */
const measuredWidths = new Map<string, Map<string, number>>();

/** One canvas context for every measurement; undefined until first asked, null without a canvas (jsdom). */
let measureContext: OffscreenCanvasRenderingContext2D | null | undefined;

function readMeasureContext(): OffscreenCanvasRenderingContext2D | null {
  if (measureContext === undefined) {
    measureContext = typeof OffscreenCanvas === "function" ? new OffscreenCanvas(1, 1).getContext("2d") : null;
  }
  return measureContext;
}

/** The root font size over 16px, as the reader's text size sets it; the map's spacing scales by it. */
export function useRemScale(): number {
  return TEXT_SIZE_ROOT_PERCENT[useTextSize()] / 100;
}

/**
 * Measures labels in the page's own font with one cached canvas context, again once the web font
 * has loaded and whenever the reader's text size changes, so a fallback face or a stale size never
 * decides where a label goes. Each (text, size) is measured once per font.
 */
export function useNameMeasure(): MeasureText {
  const textSize = useTextSize();
  const [fontsVersion, setFontsVersion] = useState(0);
  useEffect(() => {
    if (typeof document === "undefined" || !document.fonts) return;
    let cancelled = false;
    void document.fonts.ready.then(() => {
      if (!cancelled) setFontsVersion((version) => version + 1);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  // Read once per font load and text size: the family and both sizes, so measuring costs no style read.
  const fonts = useMemo(() => {
    if (readMeasureContext() === null) return null;
    const family = getComputedStyle(document.body).fontFamily;
    return { loadedFonts: fontsVersion, textSize, body: `400 ${fontPx("body")}px ${family}`, label: `400 ${fontPx("label")}px ${family}` };
  }, [fontsVersion, textSize]);
  return useCallback(
    (text: string, size: CellTextSize) => {
      const context = readMeasureContext();
      if (!context || !fonts) return estimateWidth(text, size);
      const font = fonts[size];
      let widths = measuredWidths.get(font);
      if (!widths) measuredWidths.set(font, (widths = new Map()));
      const known = widths.get(text);
      if (known !== undefined) return known;
      context.font = font;
      const width = context.measureText(text).width;
      widths.set(text, width);
      return width;
    },
    [fonts],
  );
}
