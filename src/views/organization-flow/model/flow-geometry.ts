import type { Basis, FlowArrow, FlowStep, ProcessFlow } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

/**
 * One process's flow as pixels: rows of doers top to bottom, steps left to right by their layer,
 * arrows between them, the gate on the way out of a step, and every word the drawing sets, each
 * in a box. Order, rows, layers and marks are the answer's (`organization_flow`); this file only
 * places them. An arrow keeps to three kinds of room no mark or word stands in: a row's own line
 * between two marks with nothing between them, the gutters between columns, and the channels at a
 * row's top and bottom edges; where it changes direction it turns on a round corner.
 */

export interface Point {
  x: number;
  y: number;
}

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The kinds of words the drawing sets; the page measures each in its own type. */
export type FlowFont = 'title' | 'label';

export type MeasureText = (text: string, font: FlowFont) => number;

/** The drawing's measures, in pixels. */
export const FLOW = {
  /** A step mark's radius, the map's own node radius. */
  radius: 14,
  /** Every arrow starts and ends this far from the mark it leaves and enters. */
  gap: 6,
  /** A gate diamond's half diagonal. */
  gateTip: 12,
  /** From a step mark's edge to its gate's near vertex. */
  gateLead: 30,
  rowMin: 160,
  /** A mark's centre below its row's top edge: the room above holds the goal a step changes, and arcs. */
  markDrop: 60,
  gutter: 72,
  lane: 8,
  corner: 16,
  slotMin: 150,
  slotMax: 236,
  /** Room under a row's words for the return channel. */
  bottomRoom: 28,
  titleHeight: 18,
  lineHeight: 16,
  chipHeight: 20,
  chipPad: 7,
  chipGap: 6,
  labelHeight: 16,
  labelPad: 5,
  headLength: 7,
  headHalfWidth: 3.4,
  /** How far apart two arrows leaving or entering one side of a mark start. */
  fan: 11,
  sample: 2,
} as const;

const CLEAR = FLOW.radius + FLOW.gap;

export interface FlowRowPlace {
  /** The doer's slug; `null` is the "not known yet" row. */
  slug: string | null;
  title: string | null;
  top: number;
  markY: number;
}

export interface ChipPlace {
  slug: string;
  text: string;
  box: Box;
  /** The one basis that names it, when the process has more than one account and only one names it. */
  only: Basis | null;
}

export interface TakesPlace {
  box: Box;
  values: Array<{ value: string; bases: Basis[] }>;
  differ: boolean;
}

export interface CommitmentPlace {
  slug: string;
  title: string;
  pastDue: boolean;
  due: string | null;
  box: Box;
  /** Where its tie starts: the chip it is about, or the step's words. */
  tieFrom: Point;
}

export interface GoalPlace {
  slug: string;
  title: string;
  /** The verdict of the goal's first measure, as Measures gives it. */
  verdict: string | null;
  box: Box;
  mark: Point;
}

export interface StepPlace {
  slug: string;
  index: number;
  step: FlowStep;
  row: number;
  column: number;
  x: number;
  y: number;
  /** Drawn hollow: only the written account has it. */
  hollow: boolean;
  title: string;
  titleBox: Box;
  chips: ChipPlace[];
  takes: TakesPlace | null;
  commitments: CommitmentPlace[];
  goals: GoalPlace[];
  /** Everything the step's words cover, for the panel to keep clear of. */
  extent: Box;
}

export interface GateLine {
  kind: 'title' | 'threshold' | 'decider';
  text: string;
  bases: Basis[];
  differ: boolean;
  box: Box;
}

export interface GatePlace {
  step: string;
  slug: string;
  title: string;
  x: number;
  y: number;
  lines: GateLine[];
  /** The short arrow from the step to its gate. */
  lead: { d: string; start: Point; end: Point; head: [Point, Point, Point] };
}

export interface ArrowLabelPlace {
  text: string;
  basis: Basis;
  x: number;
  y: number;
  box: Box;
}

export type ArrowRoute = 'straight' | 'arc' | 'gutter';

export interface ArrowPlace {
  index: number;
  arrow: FlowArrow;
  from: string;
  to: string;
  route: ArrowRoute;
  /** The path the stroke draws, ending where the arrowhead begins. */
  d: string;
  /** The whole path, start to tip, as points about `FLOW.sample` apart. */
  points: Point[];
  start: Point;
  end: Point;
  head: [Point, Point, Point];
  /** Its length, start to tip. */
  length: number;
  label: ArrowLabelPlace | null;
}

/** A mark an arrow must keep clear of: a step's disc or a gate's diamond. */
export interface MarkPlace {
  id: string;
  kind: 'step' | 'gate';
  x: number;
  y: number;
}

export interface FlowGeometry {
  width: number;
  height: number;
  rowHeight: number;
  rows: FlowRowPlace[];
  steps: StepPlace[];
  arrows: ArrowPlace[];
  gates: GatePlace[];
  marks: MarkPlace[];
  /** Every word box the drawing sets, but the arrows' own labels. */
  words: Array<{ owner: string; box: Box }>;
}

const BASIS_ORDER: readonly Basis[] = ['seen', 'written', 'said'];

/** The accounts a process holds, in the key's order. */
export function processBases(flow: ProcessFlow): Basis[] {
  const held = new Set<Basis>();
  for (const step of flow.steps) for (const basis of step.bases) held.add(basis);
  for (const arrow of flow.arrows) for (const basis of arrow.bases) held.add(basis);
  return BASIS_ORDER.filter((basis) => held.has(basis));
}

/** `text` cut to `room` pixels with an ellipsis, or whole when it fits. */
export function fitText(text: string, room: number, font: FlowFont, measure: MeasureText): string {
  if (measure(text, font) <= room) return text;
  const chars = Array.from(text);
  let low = 0;
  let high = chars.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (measure(`${chars.slice(0, mid).join('').trimEnd()}…`, font) <= room) low = mid;
    else high = mid - 1;
  }
  return `${chars.slice(0, low).join('').trimEnd()}…`;
}

const box = (left: number, top: number, width: number, height: number): Box => ({ left, top, right: left + width, bottom: top + height });

export function boxesOverlap(a: Box, b: Box): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

/** The distance from `point` to a box, 0 inside it. */
export function distanceToBox(point: Point, area: Box): number {
  const dx = Math.max(area.left - point.x, 0, point.x - area.right);
  const dy = Math.max(area.top - point.y, 0, point.y - area.bottom);
  return Math.hypot(dx, dy);
}

/** The distance from `point` to a mark's outline: a disc's edge, or a diamond's. */
export function distanceToMark(point: Point, mark: MarkPlace): number {
  if (mark.kind === 'step') return Math.hypot(point.x - mark.x, point.y - mark.y) - FLOW.radius;
  const tip = FLOW.gateTip;
  const corners: Point[] = [
    { x: mark.x, y: mark.y - tip }, { x: mark.x + tip, y: mark.y }, { x: mark.x, y: mark.y + tip }, { x: mark.x - tip, y: mark.y },
  ];
  if (Math.abs(point.x - mark.x) + Math.abs(point.y - mark.y) <= tip) return 0;
  let least = Infinity;
  for (let index = 0; index < corners.length; index += 1) {
    const a = corners[index]!;
    const b = corners[(index + 1) % corners.length]!;
    const along = Math.max(0, Math.min(1, ((point.x - a.x) * (b.x - a.x) + (point.y - a.y) * (b.y - a.y)) / ((b.x - a.x) ** 2 + (b.y - a.y) ** 2)));
    least = Math.min(least, Math.hypot(point.x - (a.x + (b.x - a.x) * along), point.y - (a.y + (b.y - a.y) * along)));
  }
  return least;
}

/** A path as pieces: straight lines and cubic curves, each from the last piece's end. */
type Piece = { kind: 'line'; to: Point } | { kind: 'cubic'; c1: Point; c2: Point; to: Point };

function cubicAt(p0: Point, c1: Point, c2: Point, p3: Point, t: number): Point {
  const u = 1 - t;
  return {
    x: u * u * u * p0.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * p3.x,
    y: u * u * u * p0.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * p3.y,
  };
}

/** The pieces as points about `FLOW.sample` apart, start included. */
function sample(start: Point, pieces: readonly Piece[]): Point[] {
  const points: Point[] = [start];
  let from = start;
  for (const piece of pieces) {
    if (piece.kind === 'line') {
      const steps = Math.max(1, Math.ceil(Math.hypot(piece.to.x - from.x, piece.to.y - from.y) / FLOW.sample));
      for (let step = 1; step <= steps; step += 1) points.push({ x: from.x + ((piece.to.x - from.x) * step) / steps, y: from.y + ((piece.to.y - from.y) * step) / steps });
    } else {
      const rough = Math.hypot(piece.c1.x - from.x, piece.c1.y - from.y) + Math.hypot(piece.c2.x - piece.c1.x, piece.c2.y - piece.c1.y) + Math.hypot(piece.to.x - piece.c2.x, piece.to.y - piece.c2.y);
      const steps = Math.max(2, Math.ceil(rough / FLOW.sample));
      for (let step = 1; step <= steps; step += 1) points.push(cubicAt(from, piece.c1, piece.c2, piece.to, step / steps));
    }
    from = piece.to;
  }
  return points;
}

/** A polyline through `corners`, each inner corner turned on a round bend of at most `FLOW.corner`. */
function roundedPolyline(corners: readonly Point[]): Piece[] {
  const pieces: Piece[] = [];
  const kept = corners.filter((point, index) => index === 0 || Math.hypot(point.x - corners[index - 1]!.x, point.y - corners[index - 1]!.y) > 0.01);
  for (let index = 1; index < kept.length; index += 1) {
    const corner = kept[index]!;
    const next = kept[index + 1];
    if (!next) {
      pieces.push({ kind: 'line', to: corner });
      break;
    }
    const before = kept[index - 1]!;
    const inLength = Math.hypot(corner.x - before.x, corner.y - before.y);
    const outLength = Math.hypot(next.x - corner.x, next.y - corner.y);
    const turn = Math.min(FLOW.corner, inLength / 2, outLength / 2);
    const enter = { x: corner.x + ((before.x - corner.x) / inLength) * turn, y: corner.y + ((before.y - corner.y) / inLength) * turn };
    const leave = { x: corner.x + ((next.x - corner.x) / outLength) * turn, y: corner.y + ((next.y - corner.y) / outLength) * turn };
    // A quarter turn drawn as a cubic: its handles reach 0.55 of the way to the corner.
    const k = 0.5523;
    pieces.push({ kind: 'line', to: enter });
    pieces.push({ kind: 'cubic', c1: { x: enter.x + (corner.x - enter.x) * k, y: enter.y + (corner.y - enter.y) * k }, c2: { x: leave.x + (corner.x - leave.x) * k, y: leave.y + (corner.y - leave.y) * k }, to: leave });
  }
  return pieces;
}

const pathLength = (points: readonly Point[]) => points.reduce((sum, point, index) => (index === 0 ? 0 : sum + Math.hypot(point.x - points[index - 1]!.x, point.y - points[index - 1]!.y)), 0);

/** The point `distance` along `points`, and the direction there. */
export function pointAlong(points: readonly Point[], distance: number): Point & { dx: number; dy: number } {
  let walked = 0;
  for (let index = 1; index < points.length; index += 1) {
    const a = points[index - 1]!;
    const b = points[index]!;
    const step = Math.hypot(b.x - a.x, b.y - a.y);
    if (step > 0 && walked + step >= distance) {
      const t = (distance - walked) / step;
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, dx: (b.x - a.x) / step, dy: (b.y - a.y) / step };
    }
    walked += step;
  }
  const last = points[points.length - 1]!;
  const before = points[points.length - 2] ?? last;
  const step = Math.hypot(last.x - before.x, last.y - before.y) || 1;
  return { ...last, dx: (last.x - before.x) / step, dy: (last.y - before.y) / step };
}

const round = (value: number) => Math.round(value * 10) / 10;

function pathData(points: readonly Point[]): string {
  return points.map((point, index) => `${index === 0 ? 'M' : 'L'}${round(point.x)} ${round(point.y)}`).join('');
}

/** The stroke's points, stopped where the arrowhead's base begins, and the head's three corners. */
function withHead(points: readonly Point[]): { body: Point[]; head: [Point, Point, Point] } {
  const length = pathLength(points);
  const tip = points[points.length - 1]!;
  const base = pointAlong(points, Math.max(0, length - FLOW.headLength));
  const back = pointAlong(points, Math.max(0, length - FLOW.headLength + 1));
  const body: Point[] = [];
  let walked = 0;
  for (let index = 0; index < points.length; index += 1) {
    if (index > 0) walked += Math.hypot(points[index]!.x - points[index - 1]!.x, points[index]!.y - points[index - 1]!.y);
    if (walked >= length - FLOW.headLength + 1) break;
    body.push(points[index]!);
  }
  body.push({ x: back.x, y: back.y });
  const nx = -(tip.y - base.y) / FLOW.headLength;
  const ny = (tip.x - base.x) / FLOW.headLength;
  return {
    body,
    head: [tip, { x: base.x + nx * FLOW.headHalfWidth, y: base.y + ny * FLOW.headHalfWidth }, { x: base.x - nx * FLOW.headHalfWidth, y: base.y - ny * FLOW.headHalfWidth }],
  };
}

/** The point `along` pixels from a mark's centre towards `direction` (a unit vector) that is exactly `FLOW.gap` from its outline. */
function portToward(mark: MarkPlace, direction: Point): Point {
  if (mark.kind === 'step') return { x: mark.x + direction.x * CLEAR, y: mark.y + direction.y * CLEAR };
  let low = 0;
  let high = FLOW.gateTip + FLOW.gap * 2;
  for (let step = 0; step < 40; step += 1) {
    const mid = (low + high) / 2;
    if (distanceToMark({ x: mark.x + direction.x * mid, y: mark.y + direction.y * mid }, mark) < FLOW.gap) low = mid;
    else high = mid;
  }
  return { x: mark.x + direction.x * high, y: mark.y + direction.y * high };
}

/** A port on a mark's right (`side` 1) or left (`side` -1), `dy` off its line, exactly `FLOW.gap` from its outline. */
function sidePort(mark: MarkPlace, side: 1 | -1, dy: number): Point {
  const offset = Math.max(-CLEAR + 1, Math.min(CLEAR - 1, dy));
  if (mark.kind === 'step') return { x: mark.x + side * Math.sqrt(CLEAR * CLEAR - offset * offset), y: mark.y + offset };
  let low = 0;
  let high = FLOW.gateTip + FLOW.gap * 2;
  for (let step = 0; step < 40; step += 1) {
    const mid = (low + high) / 2;
    if (distanceToMark({ x: mark.x + side * mid, y: mark.y + offset }, mark) < FLOW.gap) low = mid;
    else high = mid;
  }
  return { x: mark.x + side * high, y: mark.y + offset };
}

/** How each words line of a step reads, before it is placed. */
interface StepWords {
  title: string;
  chips: Array<{ slug: string; text: string; width: number; only: Basis | null }>;
  takes: { values: Array<{ value: string; bases: Basis[] }>; width: number; differ: boolean } | null;
  gate: { slug: string; title: string; lines: Array<Omit<GateLine, 'box'> & { width: number }> } | null;
  commitments: Array<{ slug: string; title: string; pastDue: boolean; due: string | null; width: number; about: string }>;
  goals: Array<{ slug: string; title: string; verdict: string | null; width: number }>;
  width: number;
}

/** Words the page adds to what the answer says: the words for a past-due commitment and for who decides. */
export interface FlowWords {
  pastDue: string;
  due: (date: string) => string;
  decides: (who: string) => string;
  /** A goal's mark above a step: its title and its first measure, as the page writes it. */
  goal: (goal: ProcessFlow['goals'][number]) => string;
}

const CLOCK = 12;
const SAMPLE = 14;
const DIFFERS = 12;
/** The room a goal's diamond, or its verdict mark, takes beside its words. */
const GOAL_MARK = 18;

function wordsOf(flow: ProcessFlow, step: FlowStep, measure: MeasureText, words: FlowWords, several: boolean): StepWords {
  const room = FLOW.slotMax;
  const title = fitText(step.title, room, 'title', measure);
  const allChips = step.systems.map((system) => {
    const text = fitText(system.title, room - 2 * FLOW.chipPad, 'label', measure);
    return { slug: system.slug, text, width: measure(text, 'label') + 2 * FLOW.chipPad, only: several && system.bases.length === 1 ? system.bases[0]! : null };
  });
  // The chips that fit the slot on one line; the rest are counted in a last chip.
  const chips: StepWords['chips'] = [];
  let used = 0;
  for (const [order, chip] of allChips.entries()) {
    const left = allChips.length - order - 1;
    const more = left > 0 ? measure(`+${left}`, 'label') + 2 * FLOW.chipPad + FLOW.chipGap : 0;
    if (used + chip.width + more > room) {
      const rest = allChips.length - order;
      chips.push({ slug: `+${rest}`, text: `+${rest}`, width: measure(`+${rest}`, 'label') + 2 * FLOW.chipPad, only: null });
      break;
    }
    chips.push(chip);
    used += chip.width + FLOW.chipGap;
  }
  const takesRoom = (room - CLOCK - 6 - DIFFERS) / Math.max(1, step.takes.length) - SAMPLE - 16;
  const takesValues = step.takes.map((value) => ({ value: fitText(value.value, takesRoom, 'label', measure), bases: value.bases }));
  const takes = takesValues.length === 0
    ? null
    : {
      values: takesValues,
      differ: takesValues.length > 1,
      width: CLOCK + 6 + takesValues.reduce((sum, value) => sum + SAMPLE + 6 + measure(value.value, 'label') + 10, 0) + (takesValues.length > 1 ? DIFFERS : 0),
    };
  const need = flow.gates.find((gate) => gate.step === step.slug) ?? null;
  const gate = need
    ? {
      slug: need.slug,
      title: need.title,
      lines: [
        { kind: 'title' as const, text: fitText(need.title, room - 16, 'label', measure), bases: [] as Basis[], differ: false },
        ...need.thresholds.map((threshold) => ({ kind: 'threshold' as const, text: fitText(threshold.value, room - SAMPLE - 6 - DIFFERS - 6, 'label', measure), bases: threshold.bases, differ: need.thresholdsDiffer })),
        ...(need.decidedBy.length > 0
          ? [{ kind: 'decider' as const, text: fitText(words.decides(need.decidedBy.map((who) => who.title).join(', ')), room - SAMPLE - 6 - DIFFERS - 6, 'label', measure), bases: need.decidedBy.flatMap((who) => who.bases), differ: need.decidedByDiffers }]
          : []),
      ].map((line) => ({ ...line, width: (line.kind === 'title' ? 16 : SAMPLE + 6) + measure(line.text, 'label') + (line.differ ? 6 + DIFFERS : 0) })),
    }
    : null;
  const systems = new Set(step.systems.map((system) => system.slug));
  const commitments = flow.commitments
    .filter((commitment) => commitment.about === step.slug || systems.has(commitment.about))
    .map((commitment) => {
      const said = commitment.pastDue ? words.pastDue : commitment.due ? words.due(commitment.due) : '';
      const text = fitText(commitment.title, room - 16 - measure(said, 'label') - 8, 'label', measure);
      return { slug: commitment.slug, title: text, pastDue: commitment.pastDue, due: commitment.due, about: commitment.about, width: 16 + measure(text, 'label') + 8 + measure(said, 'label') };
    });
  const goals = flow.goals
    .filter((goal) => goal.changes.includes(step.slug))
    .map((goal) => {
      // The goal's diamond before its words, its first measure's verdict mark after them.
      const text = fitText(words.goal(goal), room - 2 * GOAL_MARK, 'label', measure);
      return { slug: goal.slug, title: text, verdict: goal.measures[0]?.verdict ?? null, width: 2 * GOAL_MARK + measure(text, 'label') };
    });
  const chipsWidth = chips.reduce((sum, chip) => sum + chip.width + FLOW.chipGap, 0) - FLOW.chipGap;
  const width = Math.max(
    measure(title, 'title'),
    chipsWidth,
    takes?.width ?? 0,
    ...(gate?.lines.map((line) => line.width) ?? []),
    ...commitments.map((commitment) => commitment.width),
    ...goals.map((goal) => goal.width),
    gate ? 2 * FLOW.radius + FLOW.gateLead + 2 * FLOW.gateTip : 0,
  );
  return { title, chips, takes, gate, commitments, goals, width };
}

/** Which lines a row's steps set under their marks, so every chip of a row stands on one line. */
interface RowLines {
  chips: boolean;
  takes: boolean;
}

function linesHeight(lines: RowLines, words: StepWords): number {
  let height = FLOW.titleHeight;
  if (lines.chips) height += 4 + FLOW.chipHeight;
  if (lines.takes) height += 4 + FLOW.lineHeight;
  if (words.gate) height += 6 + words.gate.lines.length * FLOW.lineHeight;
  if (words.commitments.length > 0) height += 8 + words.commitments.length * FLOW.lineHeight;
  return height;
}

/** Each arrow's place in the drawing's columns, before it is routed. */
interface Placed {
  index: number;
  arrow: FlowArrow;
  source: MarkPlace;
  target: StepPlace;
  fromStep: StepPlace;
  route: ArrowRoute;
}

/**
 * Places `flow`: rows (only doers that hold a step, in the answer's order, then "not known yet"),
 * columns by layer (two steps of one layer in one row side by side), the words under each mark,
 * the gates, and the arrows. `measure` answers a text's width in its type.
 */
export function flowGeometry(flow: ProcessFlow, measure: MeasureText, words: FlowWords): FlowGeometry {
  const several = processBases(flow).length > 1;
  const held = new Set(flow.steps.map((step) => step.row));
  const rows = flow.rows.filter((row) => held.has(row?.slug ?? null));
  const rowIndex = new Map(rows.map((row, index) => [row?.slug ?? null, index]));

  // Columns: each layer as many columns wide as the most steps it puts in one row.
  const layers = [...new Set(flow.steps.map((step) => step.layer))].sort((a, b) => a - b);
  const subIndex = new Map<string, number>();
  const widthOfLayer = new Map<number, number>();
  for (const layer of layers) {
    const perRow = new Map<number, number>();
    for (const step of flow.steps) {
      if (step.layer !== layer) continue;
      const row = rowIndex.get(step.row) ?? 0;
      const taken = perRow.get(row) ?? 0;
      subIndex.set(step.slug, taken);
      perRow.set(row, taken + 1);
    }
    widthOfLayer.set(layer, Math.max(1, ...perRow.values()));
  }
  const firstColumn = new Map<number, number>();
  let columns = 0;
  for (const layer of layers) {
    firstColumn.set(layer, columns);
    columns += widthOfLayer.get(layer) ?? 1;
  }
  const columnOf = (step: FlowStep) => (firstColumn.get(step.layer) ?? 0) + (subIndex.get(step.slug) ?? 0);

  const stepWords = new Map(flow.steps.map((step) => [step.slug, wordsOf(flow, step, measure, words, several)]));
  const slotWidth = Array.from({ length: columns }, (): number => FLOW.slotMin);
  for (const step of flow.steps) {
    const column = columnOf(step);
    slotWidth[column] = Math.min(FLOW.slotMax, Math.max(slotWidth[column]!, stepWords.get(step.slug)!.width));
  }
  const columnLeft: number[] = [];
  let x = FLOW.gutter;
  for (let column = 0; column < columns; column += 1) {
    columnLeft.push(x);
    x += slotWidth[column]! + FLOW.gutter;
  }
  const width = x;
  /** The middle of the gutter right of `column`; -1 is the gutter before the first column. */
  const gutterX = (column: number) => (column < 0 ? FLOW.gutter / 2 : columnLeft[column]! + slotWidth[column]! + FLOW.gutter / 2);

  // Rows: one height, the tallest a row's words need.
  const rowLines: RowLines[] = rows.map(() => ({ chips: false, takes: false }));
  for (const step of flow.steps) {
    const lines = rowLines[rowIndex.get(step.row) ?? 0]!;
    const said = stepWords.get(step.slug)!;
    if (said.chips.length > 0) lines.chips = true;
    if (said.takes) lines.takes = true;
  }
  let rowHeight: number = FLOW.rowMin;
  for (const step of flow.steps) {
    const needed = FLOW.markDrop + FLOW.radius + 8 + linesHeight(rowLines[rowIndex.get(step.row) ?? 0]!, stepWords.get(step.slug)!) + FLOW.bottomRoom;
    rowHeight = Math.max(rowHeight, Math.ceil(needed));
  }
  const rowPlaces: FlowRowPlace[] = rows.map((row, index) => ({ slug: row?.slug ?? null, title: row?.title ?? null, top: index * rowHeight, markY: index * rowHeight + FLOW.markDrop }));
  const height = rows.length * rowHeight;

  // Steps and their words.
  const wordBoxes: Array<{ owner: string; box: Box }> = [];
  const steps: StepPlace[] = flow.steps.map((step, index) => {
    const row = rowIndex.get(step.row) ?? 0;
    const column = columnOf(step);
    const left = columnLeft[column]!;
    const markY = rowPlaces[row]!.markY;
    const said = stepWords.get(step.slug)!;
    const lines = rowLines[row]!;
    let top = markY + FLOW.radius + 8;
    const titleBox = box(left, top, measure(said.title, 'title'), FLOW.titleHeight);
    top += FLOW.titleHeight;
    const chips: ChipPlace[] = [];
    if (lines.chips) {
      top += 4;
      let chipLeft = left;
      for (const chip of said.chips) {
        chips.push({ slug: chip.slug, text: chip.text, only: chip.only, box: box(chipLeft, top, chip.width, FLOW.chipHeight) });
        chipLeft += chip.width + FLOW.chipGap;
      }
      top += FLOW.chipHeight;
    }
    let takes: TakesPlace | null = null;
    if (lines.takes) {
      top += 4;
      if (said.takes) takes = { values: said.takes.values, differ: said.takes.differ, box: box(left, top, said.takes.width, FLOW.lineHeight) };
      top += FLOW.lineHeight;
    }
    if (said.gate) top += 6 + said.gate.lines.length * FLOW.lineHeight;
    const commitments: CommitmentPlace[] = [];
    if (said.commitments.length > 0) top += 8;
    for (const commitment of said.commitments) {
      const chip = chips.find((candidate) => candidate.slug === commitment.about);
      commitments.push({
        slug: commitment.slug,
        title: commitment.title,
        pastDue: commitment.pastDue,
        due: commitment.due,
        box: box(chip ? chip.box.left : left, top, commitment.width, FLOW.lineHeight),
        tieFrom: chip ? { x: chip.box.left + 8, y: chip.box.bottom } : { x: left + 8, y: titleBox.bottom },
      });
      top += FLOW.lineHeight;
    }
    const goals: GoalPlace[] = said.goals.map((goal, order) => {
      const centre = markY - FLOW.radius - 26 - order * FLOW.labelHeight;
      return { slug: goal.slug, title: goal.title, verdict: goal.verdict, mark: { x: left + 6, y: centre }, box: box(left, centre - FLOW.labelHeight / 2, goal.width, FLOW.labelHeight) };
    });
    const place: StepPlace = {
      slug: step.slug,
      index,
      step,
      row,
      column,
      x: left + FLOW.radius,
      y: markY,
      hollow: step.onlyWritten,
      title: said.title,
      titleBox,
      chips,
      takes,
      commitments,
      goals,
      extent: { left, top: Math.min(markY - FLOW.radius, ...goals.map((goal) => goal.box.top)), right: left + slotWidth[column]!, bottom: top },
    };
    wordBoxes.push({ owner: step.slug, box: titleBox });
    for (const chip of chips) wordBoxes.push({ owner: step.slug, box: chip.box });
    if (takes) wordBoxes.push({ owner: step.slug, box: takes.box });
    for (const commitment of commitments) wordBoxes.push({ owner: step.slug, box: commitment.box });
    for (const goal of goals) wordBoxes.push({ owner: step.slug, box: goal.box });
    return place;
  });
  const stepBySlug = new Map(steps.map((step) => [step.slug, step]));

  // Gates: a diamond on the way out of the step, its lines under the step's words.
  const gates: GatePlace[] = [];
  const marks: MarkPlace[] = steps.map((step) => ({ id: step.slug, kind: 'step', x: step.x, y: step.y }));
  const gateOf = new Map<string, MarkPlace>();
  for (const step of steps) {
    const said = stepWords.get(step.slug)!.gate;
    if (!said) continue;
    const gx = step.x + FLOW.radius + FLOW.gateLead + FLOW.gateTip;
    const lines = rowLines[step.row]!;
    let top = step.titleBox.bottom + (lines.chips ? 4 + FLOW.chipHeight : 0) + (lines.takes ? 4 + FLOW.lineHeight : 0) + 6;
    const placed: GateLine[] = said.lines.map((line) => {
      const placedLine = { kind: line.kind, text: line.text, bases: line.bases, differ: line.differ, box: box(step.titleBox.left, top, line.width, FLOW.lineHeight) };
      top += FLOW.lineHeight;
      wordBoxes.push({ owner: step.slug, box: placedLine.box });
      return placedLine;
    });
    const start = { x: step.x + CLEAR, y: step.y };
    const end = { x: gx - FLOW.gateTip - FLOW.gap, y: step.y };
    const { body, head } = withHead(sample(start, [{ kind: 'line', to: end }]));
    gates.push({ step: step.slug, slug: said.slug, title: said.title, x: gx, y: step.y, lines: placed, lead: { d: pathData(body), start, end, head } });
    const mark: MarkPlace = { id: `${step.slug}#gate`, kind: 'gate', x: gx, y: step.y };
    marks.push(mark);
    gateOf.set(step.slug, mark);
  }

  // Arrows: what each is, then the ports on each mark's sides, then the lanes, then the paths.
  const placed: Placed[] = [];
  flow.arrows.forEach((arrow, index) => {
    const fromStep = stepBySlug.get(arrow.from);
    const target = stepBySlug.get(arrow.to);
    if (!fromStep || !target) return;
    const source = gateOf.get(arrow.from) ?? marks.find((mark) => mark.id === arrow.from)!;
    let route: ArrowRoute = 'gutter';
    if (!arrow.returns && fromStep.row === target.row && target.column > fromStep.column) {
      const between = steps.some((step) => step.row === fromStep.row && step.column > fromStep.column && step.column < target.column);
      route = between ? 'arc' : 'straight';
    }
    placed.push({ index, arrow, source, target, fromStep, route });
  });

  // A side's ports: a straight arrow on the mark's own line, those going up above it, those going down below it.
  const exitDy = new Map<number, number>();
  const entryDy = new Map<number, number>();
  const fanOut = (group: Placed[], heading: (entry: Placed) => number, into: Map<number, number>) => {
    const sorted = [...group].sort((a, b) => heading(a) - heading(b) || a.index - b.index);
    // A level arrow keeps the mark's own line, so it stays straight; the rest spread above and
    // below it. With none level, the side's ports spread evenly about the line.
    const level = sorted.findIndex((entry) => heading(entry) === 0);
    const centre = level >= 0 ? level : (sorted.length - 1) / 2;
    sorted.forEach((entry, order) => into.set(entry.index, (order - centre) * FLOW.fan));
  };
  const bySource = new Map<string, Placed[]>();
  const byTarget = new Map<string, Placed[]>();
  for (const entry of placed) {
    if (entry.route === 'arc') continue;
    bySource.set(entry.source.id, [...(bySource.get(entry.source.id) ?? []), entry]);
    byTarget.set(entry.target.slug, [...(byTarget.get(entry.target.slug) ?? []), entry]);
  }
  // Where an arrow heads from its start, and where it comes from at its end: up (-), level (0), down (+); a return comes from below.
  for (const group of bySource.values()) fanOut(group, (entry) => (entry.arrow.returns ? 2 : Math.sign(entry.target.y - entry.fromStep.y)), exitDy);
  for (const group of byTarget.values()) fanOut(group, (entry) => (entry.arrow.returns ? 2 : Math.sign(entry.fromStep.y - entry.target.y)), entryDy);

  // Lanes: each gutter and each channel gives every arrow that runs along it a lane of its own.
  const laneUsers = new Map<string, number[]>();
  const takeLane = (key: string, index: number) => laneUsers.set(key, [...(laneUsers.get(key) ?? []), index]);
  const plans = new Map<number, { out: number; into: number; channel: { row: number; edge: 'top' | 'bottom' } | null }>();
  for (const entry of placed) {
    if (entry.route !== 'gutter') continue;
    const out = entry.fromStep.column;
    const into = entry.target.column - 1;
    let channel: { row: number; edge: 'top' | 'bottom' } | null = null;
    if (entry.arrow.returns) channel = { row: entry.fromStep.row, edge: 'bottom' };
    else if (out !== into) channel = entry.target.row > entry.fromStep.row ? { row: entry.target.row, edge: 'top' } : { row: entry.target.row, edge: 'bottom' };
    plans.set(entry.index, { out, into, channel });
    takeLane(`g${out}`, entry.index);
    if (into !== out) takeLane(`g${into}`, entry.index);
    if (channel) takeLane(`c${channel.row}${channel.edge}`, entry.index);
  }
  const laneOffset = (key: string, index: number) => {
    const users = laneUsers.get(key) ?? [];
    const order = users.indexOf(index);
    return (order - (users.length - 1) / 2) * FLOW.lane;
  };

  const arrowsDrawn: Array<Omit<ArrowPlace, 'label'>> = placed.map((entry) => {
    const { source, target } = entry;
    let start: Point;
    let end: Point;
    let pieces: Piece[];
    if (entry.route === 'arc') {
      start = portToward(source, { x: Math.SQRT1_2, y: -Math.SQRT1_2 });
      end = portToward({ id: target.slug, kind: 'step', x: target.x, y: target.y }, { x: -Math.SQRT1_2, y: -Math.SQRT1_2 });
      // The arc clears every mark it passes over, and every word set above one.
      const passed = steps.filter((step) => step.row === entry.fromStep.row && step.column > entry.fromStep.column && step.column < target.column);
      const ceiling = Math.min(...passed.map((step) => Math.min(step.y - CLEAR, ...step.goals.map((goal) => goal.box.top))));
      const rowTop = rowPlaces[entry.fromStep.row]!.top;
      const peak = Math.max(rowTop + FLOW.labelHeight / 2 + 4, ceiling - FLOW.labelHeight / 2 - 4);
      const control = (peak - 0.25 * start.y) / 0.75;
      const reach = (end.x - start.x) * 0.12;
      pieces = [{ kind: 'cubic', c1: { x: start.x + reach, y: control }, c2: { x: end.x - reach, y: control }, to: end }];
    } else if (entry.route === 'straight') {
      start = sidePort(source, 1, exitDy.get(entry.index) ?? 0);
      end = sidePort({ id: target.slug, kind: 'step', x: target.x, y: target.y }, -1, entryDy.get(entry.index) ?? 0);
      const corners = start.y === end.y ? [start, end] : [start, { x: (start.x + end.x) / 2, y: start.y }, { x: (start.x + end.x) / 2, y: end.y }, end];
      pieces = roundedPolyline(corners);
    } else {
      const plan = plans.get(entry.index)!;
      start = sidePort(source, 1, exitDy.get(entry.index) ?? 0);
      end = sidePort({ id: target.slug, kind: 'step', x: target.x, y: target.y }, -1, entryDy.get(entry.index) ?? 0);
      const outX = gutterX(plan.out) + laneOffset(`g${plan.out}`, entry.index);
      const corners: Point[] = [start, { x: outX, y: start.y }];
      if (plan.channel) {
        const row = rowPlaces[plan.channel.row]!;
        const edgeY = plan.channel.edge === 'top' ? row.top + 6 : row.top + rowHeight - FLOW.bottomRoom / 2;
        const channelY = edgeY + laneOffset(`c${plan.channel.row}${plan.channel.edge}`, entry.index) * 0.75;
        const intoX = gutterX(plan.into) + laneOffset(`g${plan.into}`, entry.index);
        corners.push({ x: outX, y: channelY }, { x: intoX, y: channelY }, { x: intoX, y: end.y });
      } else {
        corners.push({ x: outX, y: end.y });
      }
      corners.push(end);
      pieces = roundedPolyline(corners);
    }
    const points = sample(start, pieces);
    const { body, head } = withHead(points);
    return { index: entry.index, arrow: entry.arrow, from: entry.arrow.from, to: entry.arrow.to, route: entry.route, d: pathData(body), points, start, end, head, length: pathLength(points) };
  });

  // Labels: each condition centred on its arrow, at the first place along it where its box meets
  // no mark, no word and no label placed before it.
  const placedLabels: Box[] = [];
  const arrows: ArrowPlace[] = arrowsDrawn.map((arrow) => {
    const condition = arrow.arrow.conditions[0];
    if (!condition) return { ...arrow, label: null };
    const text = fitText(condition.if, FLOW.slotMax, 'label', measure);
    const width = measure(text, 'label') + 2 * FLOW.labelPad;
    const fits = (centre: Point) => {
      const area = box(centre.x - width / 2, centre.y - FLOW.labelHeight / 2, width, FLOW.labelHeight);
      const clearOfMarks = marks.every((mark) => distanceToBox(mark, area) > FLOW.radius + 2);
      const clearOfWords = wordBoxes.every((word) => !boxesOverlap(word.box, area)) && placedLabels.every((label) => !boxesOverlap(label, area));
      const clearOfArrows = arrowsDrawn.every((other) => other.index === arrow.index || other.points.every((point) => distanceToBox(point, area) > 1));
      return clearOfMarks && clearOfWords && clearOfArrows ? area : null;
    };
    const fractions = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.2, 0.8];
    let chosen: { centre: Point; area: Box } | null = null;
    for (const fraction of fractions) {
      const centre = pointAlong(arrow.points, arrow.length * fraction);
      const area = fits(centre);
      if (area) {
        chosen = { centre, area };
        break;
      }
    }
    if (!chosen) {
      const centre = pointAlong(arrow.points, arrow.length / 2);
      chosen = { centre, area: box(centre.x - width / 2, centre.y - FLOW.labelHeight / 2, width, FLOW.labelHeight) };
    }
    placedLabels.push(chosen.area);
    return { ...arrow, label: { text, basis: condition.basis, x: chosen.centre.x, y: chosen.centre.y, box: chosen.area } };
  });

  return { width, height, rowHeight, rows: rowPlaces, steps, arrows, gates, marks, words: wordBoxes };
}

/**
 * The way the arrival light travels: from the first step that leaves along `basis` (seen when the
 * process has a seen arrow, else written), each time along the first arrow of that basis out of
 * the step it reached, returns left out, until none leaves; a step is never entered twice.
 */
export function arrivalWay(flow: ProcessFlow): { basis: Basis; arrows: number[]; steps: string[] } | null {
  const basis: Basis | undefined = (['seen', 'written'] as const).find((candidate) => flow.arrows.some((arrow) => !arrow.returns && arrow.bases.includes(candidate)));
  if (!basis) return null;
  const leaving = (slug: string) => flow.arrows.findIndex((arrow) => arrow.from === slug && !arrow.returns && arrow.bases.includes(basis));
  const first = flow.steps.find((step) => leaving(step.slug) >= 0);
  if (!first) return null;
  const steps = [first.slug];
  const arrows: number[] = [];
  let at = first.slug;
  for (;;) {
    const next = leaving(at);
    if (next < 0) break;
    const to = flow.arrows[next]!.to;
    if (steps.includes(to)) break;
    arrows.push(next);
    steps.push(to);
    at = to;
  }
  return { basis, arrows, steps };
}

/**
 * Where the arrow keys go from the step at `index`: right and left walk the answer's order; up and
 * down go to the row above or below, to the step there nearest across, or stay when there is none.
 */
export function walkSteps(steps: readonly Pick<StepPlace, 'row' | 'x'>[], index: number, key: 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown'): number {
  if (key === 'ArrowRight') return Math.min(steps.length - 1, index + 1);
  if (key === 'ArrowLeft') return Math.max(0, index - 1);
  const here = steps[index];
  if (!here) return index;
  const rowsThere = steps.map((step) => step.row).filter((row) => (key === 'ArrowUp' ? row < here.row : row > here.row));
  if (rowsThere.length === 0) return index;
  const row = key === 'ArrowUp' ? Math.max(...rowsThere) : Math.min(...rowsThere);
  let best = index;
  let bestDistance = Infinity;
  steps.forEach((step, candidate) => {
    if (step.row !== row) return;
    const distance = Math.abs(step.x - here.x);
    if (distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  });
  return best;
}
