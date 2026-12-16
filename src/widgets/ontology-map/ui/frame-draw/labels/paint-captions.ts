import { isPathLensNode } from "../../../model/visibility/path-lens";
import { measureLabelWidth, scaledLabelFontSize, scaledLabelFont } from "../../../render/labels";
import { placeRelationCaptions, type DrawnRelationCaption } from "../../../render/relation-captions";
import type { OntologyMapTokens } from "../../../tokens/read-map-tokens";
import { isPreviewEndpoint } from "../../../render/preview-edge";
import { passState } from "../frame-state";
import type { ReservedBox, SafeRect } from "../../../render/label-layout";
import type { FrameInputs } from "../frame-begin";
import type { EdgePrep } from "../edges/edge-prep";
import type { NodeLayer } from "../nodes/node-layer";

export function paintRelationCaptions(frame: FrameInputs, edges: EdgePrep, layer: NodeLayer, chipReservations: readonly ReservedBox[], safeRect: SafeRect): void {
  const { mapLensKind, spotlightIds, colorSelectedEdge, colorFocusedNodeId, hoveredNodeId,
    previewEdge, tokens, pathLensActive } = frame;
  const { captionCandidates } = edges;
  const { ctx, nodeDiscReservations } = layer;
  if (captionCandidates.length) {
    const pathSinks = mapLensKind === "path" && spotlightIds !== null && (pathLensActive || (colorSelectedEdge !== null && colorFocusedNodeId === null));
    const sunk = (id: string | undefined) => pathSinks && id !== undefined && id !== hoveredNodeId
      && id !== colorSelectedEdge?.sourceId && id !== colorSelectedEdge?.targetId
      && !isPreviewEndpoint(previewEdge, id) && !isPathLensNode(mapLensKind, id, spotlightIds);
    passState.drawnRelationCaptions = placeRelationCaptions(captionCandidates, [...nodeDiscReservations.map((item) => ({ ...item.bbox, sunk: sunk(item.ownerId) })), ...chipReservations.map((item) => item.bbox), ...passState.drawnLabelBoxes.map((box) => ({ ...box, sunk: sunk(box.nodeId) }))], safeRect, (text) => measureLabelWidth(ctx, 'capability', text, 1), CAPTION_HEIGHT_PX);
    drawRelationCaptions(ctx, passState.drawnRelationCaptions, tokens);
  }
}

/** A caption's box height: its line and a 4 px pad above and below. */
export const CAPTION_HEIGHT_PX = scaledLabelFontSize('capability', 1) + 8;

/** Draws each caption on a box of the canvas ground, both at the caption's ink. */
export function drawRelationCaptions(ctx: CanvasRenderingContext2D, captions: readonly DrawnRelationCaption[], tokens: Pick<OntologyMapTokens, 'canvasBgNear' | 'labelCapability'>): void {
  if (captions.length === 0) return;
  ctx.save();
  ctx.font = scaledLabelFont('capability', 1);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const caption of captions) {
    ctx.globalAlpha = caption.ink ?? 1;
    ctx.fillStyle = tokens.canvasBgNear;
    ctx.fillRect(caption.minX, caption.minY, caption.maxX - caption.minX, caption.maxY - caption.minY);
    ctx.fillStyle = tokens.labelCapability;
    ctx.fillText(caption.text, caption.x, caption.y);
  }
  ctx.restore();
}
