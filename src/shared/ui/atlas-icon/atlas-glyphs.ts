import { circle, hexagon, roundedRect, spoke } from "./glyph-geometry";

/**
 * Atlas's own icon set, drawn from scratch on a 20-unit grid: one pen, a line of
 * `--icon-stroke` with round caps and joins, ink inside the live area 2–18, and a filled dot
 * only where the drawing means a point. Each glyph is built from the four concept-kind
 * primitives (hexagon, rounded rectangle, circle, square) plus a line.
 */

/** One line of the pen. `dash` is an SVG dash array in grid units. */
export interface GlyphStroke {
  d: string;
  dash?: string;
}

/** A filled dot: a point in time, a node, a reading. The only fill a glyph may have. */
export interface GlyphPoint {
  cx: number;
  cy: number;
  r: number;
}

export interface AtlasGlyph {
  strokes: readonly GlyphStroke[];
  points: readonly GlyphPoint[];
  /** What the drawing shows, in a few words. */
  metaphor: string;
}

/** The grid every glyph is drawn on. */
export const GLYPH_GRID = 20;

export const ATLAS_GLYPHS = {
  map: {
    metaphor: "a hub with three edges to three concepts",
    strokes: [
      { d: circle(9.5, 10.5, 3) },
      { d: spoke(9.5, 10.5, 3, 16, 4) + spoke(9.5, 10.5, 3, 3.5, 5) + spoke(9.5, 10.5, 3, 14.25, 16.5) },
    ],
    points: [
      { cx: 16, cy: 4, r: 1.5 },
      { cx: 3.5, cy: 5, r: 1.25 },
      { cx: 14.25, cy: 16.5, r: 1.25 },
    ],
  },
  harness: {
    metaphor: "a project held in brackets",
    strokes: [{ d: "M6 2.75H2.75v14.5H6M14 2.75h3.25v14.5H14" }, { d: hexagon(10, 10, 5) }],
    points: [],
  },
  wiki: {
    metaphor: "a page with a page behind it",
    strokes: [
      { d: roundedRect(3.75, 5.25, 10.5, 12, 2) },
      { d: "M7.25 2.75h7a3 3 0 0 1 3 3v8" },
      { d: "M6.75 9.5h3M6.75 13h4.5" },
    ],
    points: [],
  },
  unknowns: {
    metaphor: "an open circle around a question",
    // Eight dashes close evenly on a radius of 7.25: 8 × (2.6 + 3.094) is its circumference.
    strokes: [{ d: circle(10, 10, 7.25), dash: "2.6 3.094" }, { d: "M7.8 7.7a2.2 2.2 0 1 1 3.3 1.9Q10 10.4 10 11.5" }],
    points: [{ cx: 10, cy: 14, r: 1 }],
  },
  automations: {
    metaphor: "a cycle with its next run on it",
    strokes: [{ d: "M16.77 7.4A7.25 7.25 0 1 1 12.6 3.23" }, { d: "M10 5.75V10l2.75 1.75" }],
    points: [{ cx: 15.13, cy: 4.87, r: 1.5 }],
  },
  overview: {
    metaphor: "the four kinds side by side",
    strokes: [
      { d: hexagon(5.75, 5.75, 3) },
      { d: roundedRect(11, 3.5, 6.25, 4.5, 1.25) },
      { d: circle(5.75, 14.25, 3) },
      { d: roundedRect(11.5, 11.5, 5.5, 5.5, 1.25) },
    ],
    points: [{ cx: 14.25, cy: 14.25, r: 0.85 }],
  },
  agents: {
    metaphor: "a square head on shoulders",
    strokes: [{ d: roundedRect(5.25, 2.75, 9.5, 8, 2.5) }, { d: "M3.25 17.25a4 4 0 0 1 4-4h5.5a4 4 0 0 1 4 4" }],
    points: [
      { cx: 8.25, cy: 6.75, r: 1 },
      { cx: 11.75, cy: 6.75, r: 1 },
    ],
  },
  hand: {
    metaphor: "a pointer pressing inside an app's window",
    strokes: [
      { d: "M17.25 8.25v-2.5a2.5 2.5 0 0 0-2.5-2.5h-9.5a2.5 2.5 0 0 0-2.5 2.5v7.5a2.5 2.5 0 0 0 2.5 2.5h2.5" },
      { d: "M9.75 8.75l7.5 2.9-3.2 1.45-1.45 3.2z" },
    ],
    points: [{ cx: 6, cy: 6.5, r: 1 }],
  },
  merged: {
    metaphor: "two lines joining into one",
    strokes: [
      { d: circle(5, 4.5, 1.75) },
      { d: circle(15, 4.5, 1.75) },
      { d: circle(10, 15.5, 1.75) },
      { d: "M5 6.25V7c0 2.75 5 2.25 5 5v1.75M15 6.25V7c0 2.75-5 2.25-5 5" },
    ],
    points: [],
  },
  git: {
    metaphor: "a commit line with its messages",
    strokes: [
      { d: circle(6, 6, 2) },
      { d: circle(6, 14, 2) },
      { d: "M6 2.75V4M6 8v4M6 16v1.25M11 6h6.25M11 14h3.75" },
    ],
    points: [],
  },
  workshop: {
    metaphor: "one frame split into seats",
    strokes: [
      { d: roundedRect(2.75, 3.75, 14.5, 12.5, 2.5) },
      { d: "M11 3.75v12.5M11 10h6.25" },
      { d: "M5.5 8l2 2-2 2" },
    ],
    points: [],
  },
  settings: {
    metaphor: "a project with a bore through it",
    strokes: [{ d: hexagon(10, 10, 7.25) }, { d: circle(10, 10, 2.5) }],
    points: [],
  },
  teach: {
    metaphor: "a page with one blank left to fill",
    strokes: [
      { d: roundedRect(3.75, 2.75, 12.5, 14.5, 2.5) },
      { d: "M7 6.25h6M7 14.25h3.5" },
      { d: roundedRect(7, 8.75, 6, 3, 1.25) },
    ],
    points: [],
  },
  today: {
    metaphor: "a calendar page with today as its point",
    strokes: [
      { d: roundedRect(2.75, 4.25, 14.5, 13, 2.5) },
      { d: "M2.75 8.25h14.5" },
      { d: "M6.75 2.75v3M13.25 2.75v3" },
    ],
    points: [{ cx: 10, cy: 12.75, r: 1.75 }],
  },
  forYou: {
    metaphor: "a tray holding one thing that waits to be taken",
    strokes: [
      { d: "M2.75 11.25V15.25C2.75 16.35 3.65 17.25 4.75 17.25H15.25C16.35 17.25 17.25 16.35 17.25 15.25V11.25" },
      { d: "M2.75 11.25H6.5L7.75 13.25H12.25L13.5 11.25H17.25" },
      { d: roundedRect(6.25, 3.25, 7.5, 5, 1.25) },
    ],
    points: [],
  },
  flow: {
    metaphor: "a route from a start through one step to where it arrives",
    strokes: [
      { d: circle(5, 5, 2) },
      { d: roundedRect(12.25, 2.75, 5, 4.5, 1.25) },
      { d: "M7 5h5.25M14.75 7.25v2a2.5 2.5 0 0 1-2.5 2.5h-4.75a2.5 2.5 0 0 0-2.5 2.5v.5" },
    ],
    points: [{ cx: 5, cy: 15.75, r: 1.75 }],
  },
  organization: {
    metaphor: "one seat over two, joined",
    strokes: [
      { d: roundedRect(7.25, 2.75, 5.5, 4.5, 1.25) },
      { d: "M10 7.25v2.5M5.25 13v-1.5a1.75 1.75 0 0 1 1.75-1.75h6a1.75 1.75 0 0 1 1.75 1.75V13" },
      { d: roundedRect(2.75, 13, 5, 4.25, 1.25) },
      { d: roundedRect(12.25, 13, 5, 4.25, 1.25) },
    ],
    points: [],
  },
  measures: {
    metaphor: "a reading climbing toward a dashed goal",
    // Three dashes end exactly on both ends of the 14-unit goal line: 3 × 2 + 2 × 4.
    strokes: [{ d: "M3 4.25h14", dash: "2 4" }, { d: "M3 15.25l3.5-3.75 3 2.25 5-5.5" }],
    points: [{ cx: 14.5, cy: 8.25, r: 1.6 }],
  },
  deliverables: {
    metaphor: "a page going out",
    strokes: [
      { d: roundedRect(3.25, 2.75, 10, 14.5, 2) },
      { d: "M6.25 6.75h4M6.25 10h2.5" },
      { d: "M9.75 13.75h7.5M14.75 11.25l2.5 2.5-2.5 2.5" },
    ],
    points: [],
  },
  code: {
    metaphor: "a project between code brackets",
    strokes: [{ d: "M7.25 5 2.75 10l4.5 5M12.75 5l4.5 5-4.5 5" }, { d: hexagon(10, 10, 2.25) }],
    points: [],
  },
  empty: {
    metaphor: "a project still to be drawn, with room to add",
    // Twelve dashes close evenly on a hexagon of side 7: 12 × (1.75 + 1.75) is its perimeter.
    strokes: [{ d: hexagon(10, 10, 7), dash: "1.75 1.75" }, { d: "M10 7.25v5.5M7.25 10h5.5" }],
    points: [],
  },
  folder: {
    metaphor: "a folder seen from the side",
    strokes: [{ d: "M2.75 6.25a2 2 0 0 1 2-2h3.1l1.9 2.1h5.5a2 2 0 0 1 2 2v6.4a2 2 0 0 1-2 2H4.75a2 2 0 0 1-2-2z" }],
    points: [],
  },
  lock: {
    metaphor: "a closed lock: nothing leaves",
    strokes: [{ d: roundedRect(4.25, 9, 11.5, 8.25, 2) }, { d: "M6.75 9V6.75a3.25 3.25 0 0 1 6.5 0V9" }],
    points: [],
  },
} as const satisfies Record<string, AtlasGlyph>;

export type AtlasIconName = keyof typeof ATLAS_GLYPHS;
