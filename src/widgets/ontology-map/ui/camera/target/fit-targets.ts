import type { CameraTarget } from "@/shared/lib/map-canvas/camera/camera";
import { SELECTION_NUDGE_MARGIN_PX } from "../../../model/camera/flat-selection-camera";
import { turnFitCentre, turnFitScale, type TurnFitRoom, type ViewBox } from "../../../model/dome-view/camera/turn-fit";
import type { OntologyMapTokens } from "../../../tokens/read-map-tokens";
import { centerForInsets, readSafeInsets, type OverviewFitOptions, type SafeInsetTokens } from "./safe-insets";

/** Centers `bounds` in the viewport, clamped to `[scaleMin, maxScale]`. */
export function fitWorldTarget(
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  viewportWidth: number,
  viewportHeight: number,
  maxScale: number,
  scaleMin: number,
): CameraTarget {
  const w = Math.max(1, bounds.maxX - bounds.minX);
  const h = Math.max(1, bounds.maxY - bounds.minY);
  let scale = Math.min(viewportWidth / w, viewportHeight / h);
  scale = Math.min(scale, maxScale);
  scale = Math.max(scale, scaleMin);
  return {
    tx: (bounds.minX + bounds.maxX) / 2,
    ty: (bounds.minY + bounds.maxY) / 2,
    tscale: scale,
  };
}

/**
 * A graph with this many nodes or fewer counts as "small" for the overview-fit ceiling: a just-onboarded vault has a
 * minuscule spine bbox that the plain fit blows up to `cameraScaleMax`, so it is capped at `cameraSmallGraphScaleMax`.
 */
const SMALL_GRAPH_NODE_MAX = 5;

/** The screen area the overview fit fills: the viewport less its chrome insets and the fit's pad. */
function overviewFitArea(
  viewportWidth: number,
  viewportHeight: number,
  tokens: SafeInsetTokens,
  fit?: OverviewFitOptions,
): { width: number; height: number } {
  const insets = readSafeInsets(tokens, viewportWidth, viewportHeight, fit?.padPx, fit?.labelBottomAllowance);
  return { width: Math.max(1, viewportWidth - insets.left - insets.right), height: Math.max(1, viewportHeight - insets.top - insets.bottom) };
}

/** The world-to-screen area the overview's entry camera shows: the fit area at the entry ratio. */
export function overviewEntryArea(
  viewportWidth: number,
  viewportHeight: number,
  tokens: SafeInsetTokens & Pick<OntologyMapTokens, "overviewEntryRatio">,
  fit?: OverviewFitOptions,
): { width: number; height: number } {
  const area = overviewFitArea(viewportWidth, viewportHeight, tokens, fit);
  return { width: area.width * tokens.overviewEntryRatio, height: area.height * tokens.overviewEntryRatio };
}

/**
 * The tight-fit scale against the VISIBLE area (viewport minus the fixed
 * chrome). This is the altitude band's "100%" anchor (`overviewScaleRef`) —
 * derived here so the anchor and the panel-aware overview target stay in sync.
 */
export function computeOverviewFitScale(
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  viewportWidth: number,
  viewportHeight: number,
  tokens: Pick<OntologyMapTokens, "cameraScaleMax" | "cameraScaleMin" | "cameraSmallGraphScaleMax"> & SafeInsetTokens,
  /**
   * Total node count. When ≤ `SMALL_GRAPH_NODE_MAX`, the fit is capped at
   * `cameraSmallGraphScaleMax` so a tiny vault doesn't over-zoom. Omitted: no small-graph clamp.
   */
  nodeCount?: number,
  fit?: OverviewFitOptions,
): number {
  const { width: effW, height: effH } = overviewFitArea(viewportWidth, viewportHeight, tokens, fit);
  const maxScale =
    nodeCount !== undefined && nodeCount <= SMALL_GRAPH_NODE_MAX
      ? Math.min(tokens.cameraScaleMax, tokens.cameraSmallGraphScaleMax)
      : tokens.cameraScaleMax;
  return fitWorldTarget(bounds, effW, effH, maxScale, fit?.scaleFloor ?? tokens.cameraScaleMin).tscale;
}

/**
 * The overview entry scale is the tight fit times `--map-overview-entry-ratio` (0.95), kept
 * above the far-high ratio (0.92) so `farT` lands at 0 on load. It anchors `overviewScaleRef`;
 * zooming out still crosses `farHigh` to `farLow`.
 */
/**
 * Panel-aware overview fit: the zoom is computed against the VISIBLE area (viewport minus the safe
 * insets) and the camera is shifted so the graph's own center lands at that area's center, not the
 * raw screen center, so no part of the graph hides behind a panel. Zero insets is the plain fit.
 */
export function computeOverviewCameraTarget(
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  viewportWidth: number,
  viewportHeight: number,
  tokens: Pick<OntologyMapTokens, "cameraScaleMax" | "cameraScaleMin" | "cameraSmallGraphScaleMax" | "overviewEntryRatio"> & SafeInsetTokens,
  /** Total node count, forwarded to the small-graph fit clamp. */
  nodeCount?: number,
  fit?: OverviewFitOptions,
): CameraTarget {
  const insets = readSafeInsets(tokens, viewportWidth, viewportHeight, fit?.padPx, fit?.labelBottomAllowance);
  const fitScale = computeOverviewFitScale(bounds, viewportWidth, viewportHeight, tokens, nodeCount, fit);
  const tscale = Math.min(tokens.cameraScaleMax, Math.max(fit?.scaleFloor ?? tokens.cameraScaleMin, fitScale * tokens.overviewEntryRatio));
  const centerX = (bounds.minX + bounds.maxX) / 2;
  const centerY = (bounds.minY + bounds.maxY) / 2;
  // worldToScreen centers on the raw screen midpoint; offset the camera so the
  // graph center renders at the visible-area midpoint instead.
  return { ...centerForInsets(centerX, centerY, insets, tscale), tscale };
}

/** Whether a camera shows all of `bounds` inside the viewport less its chrome, the fit's pad and entry margin left as slack. O(1). */
export function overviewStaysInView(
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  camera: CameraTarget,
  viewportWidth: number,
  viewportHeight: number,
  tokens: SafeInsetTokens,
  fit?: Pick<OverviewFitOptions, "labelBottomAllowance">,
): boolean {
  const insets = readSafeInsets(tokens, viewportWidth, viewportHeight, undefined, fit?.labelBottomAllowance);
  const screenX = (x: number) => (x - camera.tx) * camera.tscale + viewportWidth / 2;
  const screenY = (y: number) => (y - camera.ty) * camera.tscale + viewportHeight / 2;
  return screenX(bounds.minX) >= insets.left && screenX(bounds.maxX) <= viewportWidth - insets.right
    && screenY(bounds.minY) >= insets.top && screenY(bounds.maxY) <= viewportHeight - insets.bottom;
}

/** The top and bottom bands, in screen px, a lens fit keeps its bounds out of. */
export interface LensFitBand {
  top: number;
  bottom: number;
}

const NO_BAND: LensFitBand = { top: 0, bottom: 0 };

/**
 * The lens fit (expand-all, recent-changes spotlight, a lens's ranks): fits the lens bounds into the
 * width beside the side panels and between the `band`'s top and bottom, and centres them there.
 * Expand-all and the spotlight reserve no band: their bounds carry their own 18% padding
 * (`runSpotlightFit`). A lens's ranks pass the band its overlay draws in (`lensFitBand`). With zero
 * insets and no band this is exactly `fitWorldTarget`.
 */
export function computeLensFitTarget(
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  viewportWidth: number,
  viewportHeight: number,
  tokens: Pick<OntologyMapTokens, "cameraScaleMax" | "cameraScaleMin"> & SafeInsetTokens,
  band: LensFitBand = NO_BAND,
): CameraTarget {
  const insets = { left: tokens.safeInsetLeft ?? 0, right: tokens.safeInsetRight ?? 0, top: band.top, bottom: band.bottom };
  const fit = fitWorldTarget(
    bounds,
    Math.max(1, viewportWidth - insets.left - insets.right),
    Math.max(1, viewportHeight - insets.top - insets.bottom),
    tokens.cameraScaleMax,
    tokens.cameraScaleMin,
  );
  return { ...centerForInsets(fit.tx, fit.ty, insets, fit.tscale), tscale: fit.tscale };
}

export interface WorldBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/**
 * The lens fit with no lit concept under the panel at the left: a lit one the fit of `bounds` would
 * put there joins what is framed, until none stands there. Every round frames at least one more, so
 * it ends. O(lit²) at worst, one round when nothing is covered.
 */
export function fitClearOfLeftPanel(
  bounds: WorldBox,
  lit: readonly { x: number; y: number }[],
  fit: (bounds: WorldBox) => CameraTarget,
  view: { width: number; height: number; left: number },
): CameraTarget {
  let framed = bounds;
  let target = fit(framed);
  let waiting = lit;
  for (;;) {
    const isCovered = ({ x, y }: { x: number; y: number }) => {
      const screenX = (x - target.tx) * target.tscale + view.width / 2;
      const screenY = (y - target.ty) * target.tscale + view.height / 2;
      return screenX >= 0 && screenX < view.left && screenY >= 0 && screenY <= view.height;
    };
    const covered = waiting.filter(isCovered);
    if (covered.length === 0) return target;
    framed = {
      minX: Math.min(framed.minX, ...covered.map(({ x }) => x)),
      minY: Math.min(framed.minY, ...covered.map(({ y }) => y)),
      maxX: Math.max(framed.maxX, ...covered.map(({ x }) => x)),
      maxY: Math.max(framed.maxY, ...covered.map(({ y }) => y)),
    };
    waiting = waiting.filter((mark) => !isCovered(mark));
    target = fit(framed);
  }
}

/** Room round a path's concepts for their discs and the names beside them, the room a selection keeps too. */
const PATH_PAD_PX = SELECTION_NUDGE_MARGIN_PX;

/**
 * The Flat graph's path fit: the path alone, whole, in the free map the overview fits, as large as the
 * room allows but no nearer than a selection zooms (`zoomMax` times the overview), since two
 * neighbours would otherwise fill the screen, and never farther than the overview.
 */
export function pathCameraTarget(
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  viewportWidth: number,
  viewportHeight: number,
  tokens: Pick<OntologyMapTokens, "cameraScaleMax" | "cameraScaleMin" | "cameraSmallGraphScaleMax"> & SafeInsetTokens,
  overviewScale: number,
  zoomMax: number,
): CameraTarget {
  return computeOverviewCameraTarget(bounds, viewportWidth, viewportHeight, {
    ...tokens,
    overviewEntryRatio: 1,
    cameraScaleMin: Math.min(tokens.cameraScaleMin, overviewScale),
    cameraScaleMax: Math.min(tokens.cameraScaleMax, overviewScale * zoomMax),
  }, undefined, { padPx: { left: PATH_PAD_PX, right: PATH_PAD_PX, top: PATH_PAD_PX, bottom: PATH_PAD_PX } });
}

/** Half the area a dome fit fills round its centre, in screen px: the free canvas times the fill, less a disc. */
export function domeFitFreeHalfSize(
  viewportWidth: number,
  viewportHeight: number,
  insets: { left: number; right: number; top: number; bottom: number },
  nodeRadiusPx: number,
  tokens: { domeFitFill: number },
): { halfW: number; halfH: number } {
  const effW = Math.max(1, viewportWidth - insets.left - insets.right);
  const effH = Math.max(1, viewportHeight - insets.top - insets.bottom);
  const fill = tokens.domeFitFill > 0 ? tokens.domeFitFill : 1;
  return { halfW: Math.max(1, effW * fill - nodeRadiusPx * 2) / 2, halfH: Math.max(1, effH * fill - nodeRadiusPx * 2) / 2 };
}

/**
 * The cloud's own fit: the rest pose fills the free canvas as far as a whole turn still keeps every concept on
 * the canvas, so a turn never needs the camera to move. Free canvas = canvas minus the measured panels
 * (`interaction/free-area.ts`) and the `insets` bands, not the 2D map's safe rect, less `nodeRadiusPx` all round.
 */
export function computeDomeFitCameraTarget(
  /** The projected bounds of the node **centres** (world units). */
  bounds: ViewBox,
  /** The box those centres stay in over a whole turn (`domeTurnBounds`). */
  turnBounds: ViewBox,
  viewportWidth: number,
  viewportHeight: number,
  /** Live panel obstruction plus the cloud's own top/bottom bands, in screen px. */
  insets: { left: number; right: number; top: number; bottom: number },
  /** Half the widest disc the cloud draws, in screen px. */
  nodeRadiusPx: number,
  tokens: Pick<OntologyMapTokens, "cameraScaleMax" | "cameraScaleMin"> & { domeFitFill: number },
): CameraTarget {
  const room: TurnFitRoom = {
    ...domeFitFreeHalfSize(viewportWidth, viewportHeight, insets, nodeRadiusPx, tokens),
    centreX: (insets.left - insets.right) / 2,
    centreY: (insets.top - insets.bottom) / 2,
    canvasHalfW: Math.max(1, viewportWidth / 2 - nodeRadiusPx),
    canvasHalfH: Math.max(1, viewportHeight / 2 - nodeRadiusPx),
  };
  const tscale = Math.min(tokens.cameraScaleMax, turnFitScale(bounds, turnBounds, room));
  return { ...turnFitCentre(bounds, turnBounds, room, tscale), tscale };
}
