import { useLayoutEffect, useRef, useState } from "react";
import { transientSurface } from "@/shared/ui/surfaces/transient-surface";
import { currentFloatingRightBound } from "@/shared/lib/overlays/right-dock-reserve";
import { MAP_CANVAS_SURFACE_ROLE } from "@/shared/lib/map-canvas/focus-map-canvas";
import { AuthoredText } from "@/shared/ui/authored-text/authored-text";
import { placeHoverCard, type Rect } from "../interaction/hover-card-placement";
import { collectCanvasObstacles } from "../interaction/free-area";

export interface OntologyMapEdgeHoverCardProps {
  sentence: string;
  typeLabel: string;
  why: string | null;
  /** What pressing does; absent where the card explains a row that says so itself. */
  clickHint?: string;
  x: number;
  y: number;
  /**
   * What the card must not cover — the discs and names drawn near the pointer,
   * in client coordinates (`topology-pointer-hit-tests.ts#collectHoverAvoidRects`).
   * Empty keeps the card at the pointer's lower right.
   */
  avoid?: readonly Rect[];
}

const OFFSET = 14;
const CARD_MAX_WIDTH = 280;
/** Past this many lines at the ordinary width, the reason takes the wide card instead of a tall narrow one. */
const NARROW_REASON_LINES = 8;
/** The height assumed for the first paint, before the card has been measured. */
const CARD_ESTIMATED_HEIGHT = 96;
const EDGE_MARGIN = 8;
const NO_AVOID: readonly Rect[] = [];
const CONTROL_SELECTOR = 'button, a[href], input, select, textarea, [role="tab"], [role="button"]';

/**
 * The chrome standing over the map, in client coordinates: the panels on the canvas and every visible control (tool lane, utility tiles, INDEX tab), read once
 * when the card appears. A layer that lets the pointer through, or covers most of the canvas, is a container, not chrome: avoiding it would leave the card nowhere to go.
 */
function collectHoverChromeRects(doc: Document, card: Element | null): Rect[] {
  const canvas = doc.querySelector(`[data-surface-role="${MAP_CANVAS_SURFACE_ROLE}"], [data-role="${MAP_CANVAS_SURFACE_ROLE}"]`);
  if (!canvas) return [];
  const c = canvas.getBoundingClientRect();
  const canvasRect = { x: c.x, y: c.y, width: c.width, height: c.height };
  const out: Rect[] = [];
  const keep = (domElement: Element, box: DOMRect) => {
    if (card?.contains(domElement) || box.width <= 0 || box.height <= 0) return;
    if (box.width * box.height > 0.5 * c.width * c.height) return;
    if (box.right <= c.x || box.left >= c.right || box.bottom <= c.y || box.top >= c.bottom) return;
    if (getComputedStyle(domElement).pointerEvents === "none") return;
    out.push({ x: box.x, y: box.y, w: box.width, h: box.height });
  };
  for (const panel of collectCanvasObstacles(canvas, canvasRect)) {
    out.push({ x: panel.x, y: panel.y, w: panel.width, h: panel.height });
  }
  for (const domElement of doc.querySelectorAll(CONTROL_SELECTOR)) {
    if (canvas.contains(domElement) || domElement.closest('[aria-hidden="true"], [inert]')) continue;
    keep(domElement, domElement.getBoundingClientRect());
  }
  return out.filter((r) => r.w * r.h <= 0.5 * c.width * c.height);
}

export function OntologyMapEdgeHoverCard({ sentence, typeLabel, why, clickHint, x, y, avoid = NO_AVOID }: OntologyMapEdgeHoverCardProps) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const reasonRef = useRef<HTMLParagraphElement | null>(null);
  // The card's own size decides which corner clears the drawn nodes, and it is
  // only known once painted; the first paint uses the estimate and the measured
  // size corrects it in the same frame, before the person sees it.
  const [size, setSize] = useState({ w: CARD_MAX_WIDTH, h: CARD_ESTIMATED_HEIGHT });
  const [chrome, setChrome] = useState<readonly Rect[]>(NO_AVOID);
  // Measured once on arrival, in the same frame as the size, before the card is seen.
  useLayoutEffect(() => {
    setChrome(collectHoverChromeRects(document, cardRef.current));
  }, []);
  useLayoutEffect(() => {
    const element = cardRef.current;
    if (!element) return;
    // The card takes no scroll and no press, so it shows the whole reason: measured at the ordinary
    // width first, then widened in the same frame when that would run long.
    element.dataset.wide = "false";
    const reason = reasonRef.current;
    if (reason && reason.offsetHeight > NARROW_REASON_LINES * Number.parseFloat(getComputedStyle(reason).lineHeight) + 1) {
      element.dataset.wide = "true";
    }
    const box = element.getBoundingClientRect();
    if (box.width <= 0 || box.height <= 0) return;
    setSize((current) =>
      Math.abs(current.w - box.width) < 1 && Math.abs(current.h - box.height) < 1
        ? current
        : { w: box.width, h: box.height },
    );
    // The size follows the words, so the words are the reason to measure again.
  }, [sentence, typeLabel, why, clickHint]);
  const viewportHeight = typeof window !== "undefined" ? window.innerHeight : 1080;
  const bounds = {
    x: EDGE_MARGIN,
    y: EDGE_MARGIN,
    w: Math.max(size.w, currentFloatingRightBound() - 2 * EDGE_MARGIN),
    h: Math.max(size.h, viewportHeight - 2 * EDGE_MARGIN),
  };
  const { left, top, corner } = placeHoverCard({ x, y }, size, avoid, bounds, OFFSET, chrome);
  return (
    <div
      ref={cardRef}
      data-corner={corner}
      {...transientSurface("hint")}
      data-testid="map-edge-hover-card"
      // Not chrome and not a panel: without this the card's first-paint rect was read back as
      // chrome and the card fled its own shadow onto the drawn nodes.
      data-topology-camera-obstacle="none"
      role="status"
      // `w-max`: without it the width measured near the right edge is the room left there, and the card is placed by a width it will not have.
      className="group/card pointer-events-none fixed z-40 flex w-max max-w-[280px] flex-col data-[wide=true]:max-w-[400px] gap-1 rounded-[var(--map-panel-radius)] border border-[color:var(--map-panel-border)] bg-[color:var(--map-panel-surface)] px-3 py-2 shadow-[var(--map-panel-shadow)]"
      style={{ left, top }}
    >
      <p className="font-mono text-caption uppercase tracking-[var(--tracking-caps-12)] text-[color:var(--map-panel-text-tertiary)]">
        {typeLabel}
      </p>
      {/* The recorded reason leads when there is one: the templated sentence is true of every edge of its
         type, so with a `relation_notes` note the note leads and the template drops to a caption. */}
      {why ? (
        <>
          <p className="text-label leading-label text-[color:var(--map-panel-text-secondary)]">{sentence}</p>
          {/* The wide card holds a paragraph, so it reads at the body weight and leading. The clamp is only for a reason taller than a 640px window. */}
          <p
            ref={reasonRef}
            data-testid="map-edge-hover-why"
            className="line-clamp-[26] text-body font-[var(--font-weight-signature)] leading-label group-data-[wide=true]/card:font-normal group-data-[wide=true]/card:leading-body text-[color:var(--map-panel-text-primary)]"
          >
            <AuthoredText text={why} codeClassName="font-mono text-label" />
          </p>
        </>
      ) : (
        <p className="text-body font-[var(--font-weight-signature)] leading-label text-[color:var(--map-panel-text-primary)]">
          {sentence}
        </p>
      )}
      {clickHint ? <p className="text-label text-[color:var(--map-panel-text-quaternary)]">{clickHint}</p> : null}
    </div>
  );
}
