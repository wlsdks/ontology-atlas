import type { DriftMarks } from "./drift-track";

export interface AxisLabelWidths {
  document: number;
  code: number;
  /** Both ticks named in one label, for ticks too close to name apart. */
  both: number;
}

/** Left edges in pixels; null where that label is not drawn. */
export interface AxisLabelPlaces {
  document: number | null;
  code: number | null;
  both: number | null;
}

/**
 * Where the labels under a drift axis sit: each centred under its tick and kept inside the track;
 * two that would touch become one label centred between the ticks. The axis's scale is said once,
 * above the rows, so no row has to fit it beside its own labels. A tick past the axis's start sits
 * at 0. O(1).
 */
export function placeAxisLabels(marks: DriftMarks, trackPx: number, widths: AxisLabelWidths, gapPx: number): AxisLabelPlaces {
  const at = (percent: number | null, beyond: boolean) => (percent === null ? null : beyond ? 0 : (percent / 100) * trackPx);
  const document = at(marks.documentPercent, marks.documentBeyond);
  const code = at(marks.codePercent, marks.codeBeyond);
  const centred = (tick: number, width: number) => Math.min(Math.max(tick - width / 2, 0), Math.max(0, trackPx - width));
  const places: AxisLabelPlaces = { document: null, code: null, both: null };
  if (document !== null && code !== null) {
    const documentLeft = centred(document, widths.document);
    const codeLeft = centred(code, widths.code);
    if (documentLeft + widths.document + gapPx <= codeLeft) {
      places.document = documentLeft;
      places.code = codeLeft;
    } else places.both = centred((document + code) / 2, widths.both);
  } else if (document !== null) places.document = centred(document, widths.document);
  else if (code !== null) places.code = centred(code, widths.code);
  return places;
}
