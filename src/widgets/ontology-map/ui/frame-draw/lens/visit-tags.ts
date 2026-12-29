import { FONT_WEIGHT } from "@/shared/ui/tokens/font-weight";
import type { Box } from "../../../dial/dial-shapes";
import { lastDomainDiscs, lastDrawnDiscs, lastDrawnDots, lastProjectDiscs } from "../../../flat-graph/frame";
import { font } from "../../../flat-graph/names/titles";
import type { FrameInputs } from "../frame-begin";
import { standTag, visitTagSpots, type LensDisc, type Occupied } from "./rank-tag";

/** The tag of the list of visits, drawn the same size on the map. */
const TAG_PX = 18;
const FIGURE_PX = 11.5;
const GAP_PX = 4;

export interface VisitTag {
  id: string;
  step: number;
  box: Box;
  /** The last step of the walk, drawn filled. */
  isNewest: boolean;
}

interface VisitTagsInput {
  stepsById: ReadonlyMap<string, readonly number[]>;
  newestId: string | null;
  marks: readonly LensDisc[];
  free: Box;
  obstacles?: readonly Box[];
  occupied: Occupied;
}

/**
 * Each walked concept's number on the free side of its mark, the newest first so it keeps its side.
 * A concept visited twice wears its latest number, as its row does. O(walked × (names + marks)).
 */
export function planVisitTags({ stepsById, newestId, marks, free, obstacles, occupied }: VisitTagsInput): VisitTag[] {
  const walked = marks
    .flatMap((mark) => {
      const step = stepsById.get(mark.id)?.at(-1);
      return step === undefined ? [] : [{ mark, step }];
    })
    .sort((a, b) => b.step - a.step);
  const nameOf = new Map(occupied.labels.map((label) => [label.nodeId, label]));
  const tags: VisitTag[] = [];
  const boxes: Box[] = [];
  for (const { mark, step } of walked) {
    const box = standTag({
      disc: mark, spots: visitTagSpots(mark.r + GAP_PX + TAG_PX / 2), half: TAG_PX / 2, name: nameOf.get(mark.id) ?? null,
      tags: boxes, free, obstacles, occupied,
    });
    if (box === null) continue;
    boxes.push(box);
    tags.push({ id: mark.id, step, box, isNewest: mark.id === newestId });
  }
  return tags;
}

let lastTags: VisitTag[] | null = null;
interface TagLook {
  cornerPx: number;
  fontFamily: string;
  /** The outline of every number but the newest, quieter than its figure. */
  edge: string;
}
let look: (TagLook & { doc: Document }) | null = null;

/** The app's micro corner and its figures' face, read once per document: a canvas cannot resolve `var()`. */
function tagLook(): TagLook {
  if (look?.doc !== document) {
    const style = getComputedStyle(document.documentElement);
    const cornerPx = Number.parseFloat(style.getPropertyValue("--radius-micro"));
    look = { doc: document, cornerPx: Number.isFinite(cornerPx) ? cornerPx : 0, fontFamily: style.getPropertyValue("--font-mono").trim() || "monospace", edge: style.getPropertyValue("--map-panel-text-tertiary").trim() };
  }
  return look;
}

/** The numbers the last frame drew, or null while the list of visits is closed: for the browser probe. */
export function lastVisitTags(): readonly VisitTag[] | null {
  return lastTags;
}

/** Numbers the walk on the Flat graph the frame just drew, while the list of visits is open or fading. */
export function paintVisitTags(frame: FrameInputs, free: Box, labels: Occupied["labels"]): void {
  const ink = frame.trailStarInk;
  if (!frame.trailLensActive || frame.trailRamp <= 0.001 || ink === null) {
    lastTags = null;
    return;
  }
  const marks: LensDisc[] = [];
  for (const drawn of [lastDrawnDiscs(), lastDomainDiscs(), lastProjectDiscs()]) for (const disc of drawn) if (disc.ink > 0.001) marks.push(disc);
  for (const dot of lastDrawnDots()) if (dot.alpha > 0.001) marks.push(dot);
  lastTags = planVisitTags({
    stepsById: frame.footprintStepsById, newestId: frame.footprintNewestId, marks, free,
    obstacles: frame.panelInsets?.nameObstacles, occupied: { labels, discs: marks },
  });
  const { ctx, tokens } = frame;
  const { cornerPx, fontFamily, edge } = tagLook();
  ctx.save();
  ctx.globalAlpha = frame.trailRamp;
  ctx.font = font(FONT_WEIGHT.strong, FIGURE_PX, fontFamily);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineWidth = 1;
  for (const { box, step, isNewest } of lastTags) {
    ctx.beginPath();
    ctx.roundRect(box.minX + 0.5, box.minY + 0.5, TAG_PX - 1, TAG_PX - 1, cornerPx);
    // The ground inside keeps a line passing under the tag from crossing its figure.
    ctx.fillStyle = isNewest ? ink : tokens.canvasBgNear;
    ctx.fill();
    ctx.strokeStyle = isNewest ? ink : edge;
    ctx.stroke();
    ctx.fillStyle = isNewest ? tokens.canvasBgNear : ink;
    ctx.fillText(String(step), (box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2);
  }
  ctx.restore();
}
