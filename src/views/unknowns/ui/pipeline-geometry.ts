/** A box in the pipeline's own coordinates, px from its top-left corner. */
export interface PipelineBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export type BinKey = 'forYou' | 'needsRun' | 'settled';

export interface PipelineGeometryInput {
  /** The field's domain rows: the funnel's mouth spans their height. */
  field: PipelineBox;
  node: PipelineBox;
  /** Each bin's box; the outlet meets its header. Empty in the narrow layout, where no outlet is drawn. */
  bins: ReadonlyArray<{ key: BinKey; box: PipelineBox }>;
  /** Lines the next turn takes; 0 draws no funnel. */
  batchSize: number;
  /** Lines the last turn sent to each bin, and how many it left unchanged; `null` before any turn. */
  lastTurn: { forYou: number; needsRun: number; settled: number; same: number } | null;
}

export interface PipelineOutlet {
  key: BinKey;
  d: string;
  widthPx: number;
  dashed: boolean;
}

export interface PipelineGeometry {
  /** The closed funnel from the field's right edge into the node, and its 1px mouth line. */
  funnel: { d: string; mouth: string } | null;
  /** The funnel's centre line, the path an in-flight dot travels. */
  flight: string | null;
  outlets: PipelineOutlet[];
  /** Unchanged lines going back to the field, from the node's foot. */
  returnPath: string | null;
}

/** The funnel's mouth stands this far right of the field, so it never touches a dot. */
const MOUTH_GAP_PX = 8;
const FUNNEL_PX_PER_LINE = 1.4;
const FUNNEL_MIN_PX = 10;
/** The outlet meets a bin on its header row, the row its shape and count stand on. */
const BIN_HEADER_Y_PX = 18;
const OUTLET_PX_PER_LINE = 1.2;
/** The return path leaves the node this far in from its left edge. */
const RETURN_INSET_PX = 40;
const RETURN_DROP_PX = 40;

const round = (value: number) => Math.round(value * 10) / 10;
const point = (x: number, y: number) => `${round(x)} ${round(y)}`;

/** A horizontal S-curve: control points halfway across, so it leaves and arrives level. */
function sCurve(fromX: number, fromY: number, toX: number, toY: number): string {
  const midX = (fromX + toX) / 2;
  return `M${point(fromX, fromY)} C${point(midX, fromY)}, ${point(midX, toY)}, ${point(toX, toY)}`;
}

/**
 * The pipeline's flows from the measured boxes: the funnel narrowing from the field's full height
 * to the batch's width at the node's left middle, the outlets from the node's right middle to each
 * bin (dashed before any turn, as wide as the lines that went there after one), and the unchanged
 * lines' way back. Pure; O(b) for b bins.
 */
export function pipelineGeometry({ field, node, bins, batchSize, lastTurn }: PipelineGeometryInput): PipelineGeometry {
  const inY = (node.top + node.bottom) / 2;
  let funnel: PipelineGeometry['funnel'] = null;
  let flight: string | null = null;
  if (batchSize > 0 && field.bottom > field.top && node.left > field.right) {
    const mouthX = field.right + MOUTH_GAP_PX;
    const halfWidth = Math.max(FUNNEL_MIN_PX, batchSize * FUNNEL_PX_PER_LINE) / 2;
    const midX = (mouthX + node.left) / 2;
    funnel = {
      d: [
        `M${point(mouthX, field.top)}`,
        `C${point(midX, field.top)}, ${point(midX, inY - halfWidth)}, ${point(node.left, inY - halfWidth)}`,
        `L${point(node.left, inY + halfWidth)}`,
        `C${point(midX, inY + halfWidth)}, ${point(midX, field.bottom)}, ${point(mouthX, field.bottom)}`,
        'Z',
      ].join(' '),
      mouth: `M${point(mouthX, field.top)} V${round(field.bottom)}`,
    };
    flight = sCurve(mouthX, (field.top + field.bottom) / 2, node.left, inY);
  }

  const outlets = bins.map(({ key, box }): PipelineOutlet => {
    const lines = lastTurn ? lastTurn[key] : 0;
    return {
      key,
      d: sCurve(node.right, inY, box.left, box.top + BIN_HEADER_Y_PX),
      widthPx: lastTurn ? round(1 + lines * OUTLET_PX_PER_LINE) : 1,
      dashed: lastTurn === null,
    };
  });

  let returnPath: string | null = null;
  if (lastTurn && lastTurn.same > 0 && bins.length > 0) {
    const fromX = node.left + RETURN_INSET_PX;
    const toX = Math.min(field.right - RETURN_INSET_PX / 2, fromX);
    const dropY = node.bottom + RETURN_DROP_PX;
    returnPath = `M${point(fromX, node.bottom)} C${point(fromX, dropY)}, ${point(field.right - RETURN_INSET_PX, dropY)}, ${point(toX, field.bottom - 4)}`;
  }
  return { funnel, flight, outlets, returnPath };
}
