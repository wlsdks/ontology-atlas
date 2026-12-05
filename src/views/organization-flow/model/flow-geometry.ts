import type { Basis, FlowArrow, FlowStep, ProcessFlow } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

/**
 * One process's flow as pixels: rows of doers top to bottom, steps left to right by their layer,
 * arrows between them, the gate on the way out of a step, and every word the drawing sets, each
 * in a box. Order, rows, layers and marks are the answer's (`organization_flow`); this file only
 * places them. An arrow is one smooth curve from the right of the mark it leaves to the left of
 * the mark it enters: straight within a row, one S between rows, an arc above a row for a skip,
 * an arc under it for a return. A curve that would meet a mark or a word moves its columns apart
 * until none does.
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
  /** A step mark's radius, the map's own document mark. */
  radius: 14,
  /** Every arrow starts and ends this far from the mark it leaves and enters. */
  gap: 6,
  /** A gate diamond's half diagonal. */
  gateTip: 12,
  /** From a step mark's edge to its gate's near vertex. */
  gateLead: 30,
  /** A row's least height; a row grows only when its own words need more. */
  rowMin: 150,
  /** The least room above a mark in its row. */
  above: 44,
  /** Room under a row's lowest words, and more when a return runs under it. */
  below: 20,
  returnRoom: 36,
  /** The least distance between two columns' text start lines, and the most a column may gain to fill the room. */
  spacing: 120,
  spread: 200,
  /** Between one step's words and the next mark in its row. */
  apart: 56,
  /** The drawing's margin at its left and right. */
  edge: 28,
  /** How far a column moves when an arrow or a label finds no room. */
  nudge: 12,
  slotMax: 236,
  titleHeight: 18,
  lineHeight: 16,
  chipHeight: 20,
  chipPad: 7,
  chipGap: 6,
  /** A goal's line above a step. */
  labelHeight: 16,
  /** A condition wraps at this width and never cuts. */
  labelWidth: 150,
  labelLine: 15,
  labelPad: 5,
  headLength: 7,
  headHalfWidth: 3.4,
  /** How far apart two arrows leaving or entering one side of a mark start. */
  fan: 11,
  /** How far two arrows between the same two marks part at mid-span. */
  part: 5,
  /** How far an arrow keeps from every word and every mark but its own two. */
  clear: 4,
  sample: 2,
} as const;

const CLEAR = FLOW.radius + FLOW.gap;

export interface FlowRowPlace {
  /** The doer's slug; `null` is the "not known yet" row. */
  slug: string | null;
  title: string | null;
  top: number;
  height: number;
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
  /** Its first measure's latest value and target, on a second line; `null` with no value. */
  detail: string | null;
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
  /** The whole condition. */
  text: string;
  /** The condition as it wraps. */
  lines: string[];
  basis: Basis;
  x: number;
  y: number;
  box: Box;
}

export type ArrowRoute = 'straight' | 'arc' | 'curve' | 'return';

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
  goals: Array<{ slug: string; title: string; detail: string | null; verdict: string | null; width: number }>;
  width: number;
}

/** Words the page adds to what the answer says: the words for a past-due commitment and for who decides. */
export interface FlowWords {
  pastDue: string;
  due: (date: string) => string;
  decides: (who: string) => string;
  /** A goal's mark above a step: its name, and its first measure's latest value and target as the page writes them. */
  goal: (goal: ProcessFlow['goals'][number]) => { name: string; detail: string | null };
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
  // Every line of a gate as wide as its widest, so the differs marks stand in one column at their right.
  if (gate) {
    const widest = Math.max(...gate.lines.map((line) => line.width));
    for (const line of gate.lines) line.width = widest;
  }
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
      // The goal's diamond before its name, its value and target whole on a second line with the verdict mark after them.
      const said = words.goal(goal);
      const verdict = goal.measures[0]?.verdict ?? null;
      const width = GOAL_MARK + Math.max(measure(said.name, 'label'), said.detail ? measure(said.detail, 'label') + (verdict ? GOAL_MARK : 0) : 0);
      return { slug: goal.slug, title: said.name, detail: said.detail, verdict, width };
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

/** How far a step's words reach under its mark's centre. */
function wordsBelow(lines: RowLines, said: StepWords): number {
  let height = FLOW.radius + 8 + FLOW.titleHeight;
  if (lines.chips) height += 4 + FLOW.chipHeight;
  if (lines.takes) height += 4 + FLOW.lineHeight;
  if (said.gate) height += 6 + said.gate.lines.length * FLOW.lineHeight;
  if (said.commitments.length > 0) height += 8 + said.commitments.length * FLOW.lineHeight;
  return height;
}

/** How far a step's goals reach above its mark's centre. */
function goalsAbove(said: StepWords): number {
  if (said.goals.length === 0) return 0;
  return FLOW.radius + 10 + said.goals.reduce((sum, goal) => sum + (goal.detail ? 2 : 1) * FLOW.labelHeight + 4, 0);
}

/** `text` in lines no wider than `width`, broken between words; a word wider than that keeps a line of its own. */
export function wrapText(text: string, width: number, font: FlowFont, measure: MeasureText): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (line && measure(next, font) > width) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  if (lines.length < 2) return lines.length > 0 ? lines : [''];
  // As many lines as the width needs, each about as long as the others, so no word stands alone.
  const whole = measure(text, font);
  for (let narrower = Math.ceil(whole / lines.length); narrower < width; narrower += 4) {
    const even = wrapText(text, narrower, font, measure);
    if (even.length === lines.length) return even;
  }
  return lines;
}

/** Each arrow's ends and kind, before it is drawn. */
interface Planned {
  index: number;
  arrow: FlowArrow;
  source: MarkPlace;
  fromStep: StepPlace;
  target: StepPlace;
  route: ArrowRoute;
}

/** An S between rows may keep level longer at either end, so it passes a step's words before it turns. */
const CURVE_HANDLES: ReadonlyArray<[number, number]> = [[0.5, 0.5], [0.7, 0.3], [0.3, 0.7], [0.9, 0.15], [0.15, 0.9], [0.75, 0.75], [0.35, 0.35]];
/** How far a return reaches right of its start, and left of its end, before it turns. */
const RETURN_REACH: ReadonlyArray<[number, number]> = [[90, 70], [140, 100], [200, 140], [260, 180]];

const LABEL_AT = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.18, 0.82];

const unionBox = (boxes: readonly Box[]): Box => ({
  left: Math.min(...boxes.map((entry) => entry.left)),
  top: Math.min(...boxes.map((entry) => entry.top)),
  right: Math.max(...boxes.map((entry) => entry.right)),
  bottom: Math.max(...boxes.map((entry) => entry.bottom)),
});

/**
 * Places `flow`: rows (only doers that hold a step, in the answer's order, then "not known yet"),
 * columns by layer (two steps of one layer in one row side by side), the words under each mark,
 * the gates, and the arrows. `measure` answers a text's width in its type; `room` is the width the
 * drawing may spread its columns over, never past `FLOW.spread` more a column.
 */
export function flowGeometry(flow: ProcessFlow, measure: MeasureText, words: FlowWords, room = 0): FlowGeometry {
  const several = processBases(flow).length > 1;
  const held = new Set(flow.steps.map((step) => step.row));
  const rows = flow.rows.filter((row) => held.has(row?.slug ?? null));
  const rowIndex = new Map(rows.map((row, index) => [row?.slug ?? null, index]));
  const rowOf = (step: FlowStep) => rowIndex.get(step.row) ?? 0;

  // Columns: each layer as many columns wide as the most steps it puts in one row.
  const layers = [...new Set(flow.steps.map((step) => step.layer))].sort((a, b) => a - b);
  const subIndex = new Map<string, number>();
  const widthOfLayer = new Map<number, number>();
  for (const layer of layers) {
    const perRow = new Map<number, number>();
    for (const step of flow.steps) {
      if (step.layer !== layer) continue;
      const row = rowOf(step);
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
  const contentWidth = (step: FlowStep) => Math.max(2 * FLOW.radius, stepWords.get(step.slug)!.width);
  const bySlug = new Map(flow.steps.map((step) => [step.slug, step]));

  // What each arrow is, from the answer alone: a return or a way back runs under its row.
  const kinds = new Map<number, ArrowRoute>();
  flow.arrows.forEach((arrow, index) => {
    const from = bySlug.get(arrow.from);
    const to = bySlug.get(arrow.to);
    if (!from || !to) return;
    if (arrow.returns || columnOf(to) <= columnOf(from)) kinds.set(index, 'return');
    else if (rowOf(from) !== rowOf(to)) kinds.set(index, 'curve');
    else kinds.set(index, flow.steps.some((step) => rowOf(step) === rowOf(from) && columnOf(step) > columnOf(from) && columnOf(step) < columnOf(to)) ? 'arc' : 'straight');
  });

  // Rows: each as tall as its own words, goals, arcs and returns need, never less than rowMin.
  const rowLines: RowLines[] = rows.map(() => ({ chips: false, takes: false }));
  for (const step of flow.steps) {
    const lines = rowLines[rowOf(step)]!;
    const said = stepWords.get(step.slug)!;
    if (said.chips.length > 0) lines.chips = true;
    if (said.takes) lines.takes = true;
  }
  const above: number[] = rows.map(() => FLOW.above);
  const below: number[] = rows.map(() => 0);
  const returnsUnder = new Set<number>();
  for (const step of flow.steps) {
    const row = rowOf(step);
    const said = stepWords.get(step.slug)!;
    above[row] = Math.max(above[row]!, goalsAbove(said) + 8);
    below[row] = Math.max(below[row]!, wordsBelow(rowLines[row]!, said));
  }
  flow.arrows.forEach((arrow, index) => {
    const from = bySlug.get(arrow.from);
    const to = bySlug.get(arrow.to);
    if (!from || !to) return;
    const row = rowOf(from);
    if (kinds.get(index) === 'return') returnsUnder.add(row);
    if (kinds.get(index) === 'arc') {
      const passed = flow.steps.filter((step) => rowOf(step) === row && columnOf(step) > columnOf(from) && columnOf(step) < columnOf(to));
      const label = arrow.conditions.length > 0 ? 2 * FLOW.labelLine + 8 : 0;
      above[row] = Math.max(above[row]!, FLOW.radius + 12 + label, ...passed.map((step) => goalsAbove(stepWords.get(step.slug)!) + 14 + label));
    }
  });
  let rowTop = 0;
  const rowPlaces: FlowRowPlace[] = rows.map((row, index) => {
    const needed = above[index]! + below[index]! + (returnsUnder.has(index) ? FLOW.returnRoom : FLOW.below);
    const height = Math.max(FLOW.rowMin, Math.ceil(needed));
    // A row taller than it needs keeps a little of the spare room above its marks.
    const lift = Math.round((height - needed) * 0.4);
    const place = { slug: row?.slug ?? null, title: row?.title ?? null, top: rowTop, height, markY: rowTop + above[index]! + lift };
    rowTop += height;
    return place;
  });
  const height = rowTop;

  // Columns, as close as the words of a row allow, then spread over the room.
  const columnLeft: number[] = [];
  for (let column = 0; column < columns; column += 1) {
    let left = column === 0 ? FLOW.edge : columnLeft[column - 1]! + FLOW.spacing;
    for (const step of flow.steps) {
      if (columnOf(step) !== column) continue;
      for (const before of flow.steps) {
        if (rowOf(before) === rowOf(step) && columnOf(before) < column) left = Math.max(left, columnLeft[columnOf(before)]! + contentWidth(before) + FLOW.apart);
      }
    }
    columnLeft.push(left);
  }
  const reach = (lefts: readonly number[]) => Math.max(0, ...flow.steps.map((step) => lefts[columnOf(step)]! + contentWidth(step))) + FLOW.edge;

  // A curve or a condition that finds no room moves its target's column, and every column after it,
  // right; once every arrow has room, the columns spread over what is left of the room.
  let spread = false;
  for (let attempt = 0; ; attempt += 1) {
    const placed = place(columnLeft);
    if (placed.crowded.size > 0 && attempt < 60) {
      // Each column that lacked room moves away from the one before it.
      for (const crowdedColumn of placed.crowded) for (let column = crowdedColumn; column < columns; column += 1) columnLeft[column] = columnLeft[column]! + FLOW.nudge;
      continue;
    }
    if (spread || room <= placed.geometry.width || columns < 2) return placed.geometry;
    spread = true;
    const extra = Math.min(FLOW.spread, (room - placed.geometry.width) / (columns - 1));
    for (let column = 1; column < columns; column += 1) columnLeft[column] = columnLeft[column]! + column * extra;
  }

  function place(lefts: readonly number[]): { geometry: FlowGeometry; crowded: Set<number> } {
    const crowded = new Set<number>();
    const crowd = (column: number) => {
      if (column > 0) crowded.add(column);
    };

    // Steps and their words.
    const wordBoxes: Array<{ owner: string; box: Box }> = [];
    const steps: StepPlace[] = flow.steps.map((step, index) => {
      const row = rowOf(step);
      const column = columnOf(step);
      const left = lefts[column]!;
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
      // Goals stack upwards from just above the mark, each its name and then its value and target.
      let goalBottom = markY - FLOW.radius - 10;
      const goals: GoalPlace[] = said.goals.map((goal) => {
        const tall = (goal.detail ? 2 : 1) * FLOW.labelHeight;
        const boxTop = goalBottom - tall;
        goalBottom = boxTop - 4;
        return { slug: goal.slug, title: goal.title, detail: goal.detail, verdict: goal.verdict, mark: { x: left + 6, y: boxTop + FLOW.labelHeight / 2 }, box: box(left, boxTop, goal.width, tall) };
      });
      wordBoxes.push({ owner: step.slug, box: titleBox });
      for (const chip of chips) wordBoxes.push({ owner: step.slug, box: chip.box });
      if (takes) wordBoxes.push({ owner: step.slug, box: takes.box });
      for (const commitment of commitments) wordBoxes.push({ owner: step.slug, box: commitment.box });
      for (const goal of goals) wordBoxes.push({ owner: step.slug, box: goal.box });
      const extent = unionBox([box(left, markY - FLOW.radius, 2 * FLOW.radius, 2 * FLOW.radius), titleBox, ...chips.map((chip) => chip.box), ...(takes ? [takes.box] : []), ...commitments.map((entry) => entry.box), ...goals.map((goal) => goal.box)]);
      return { slug: step.slug, index, step, row, column, x: left + FLOW.radius, y: markY, hollow: step.onlyWritten, title: said.title, titleBox, chips, takes, commitments, goals, extent };
    });
    const stepBySlug = new Map(steps.map((step) => [step.slug, step]));

    // Gates: a diamond on the way out of the step, its lines under the step's words on their start line.
    const gates: GatePlace[] = [];
    const marks: MarkPlace[] = steps.map((step) => ({ id: step.slug, kind: 'step', x: step.x, y: step.y }));
    const gateOf = new Map<string, MarkPlace>();
    for (const step of steps) {
      const said = stepWords.get(step.slug)!.gate;
      if (!said) continue;
      const gx = step.x + FLOW.radius + FLOW.gateLead + FLOW.gateTip;
      const lines = rowLines[step.row]!;
      let top = step.titleBox.bottom + (lines.chips ? 4 + FLOW.chipHeight : 0) + (lines.takes ? 4 + FLOW.lineHeight : 0) + 6;
      const placedLines: GateLine[] = said.lines.map((line) => {
        const placedLine = { kind: line.kind, text: line.text, bases: line.bases, differ: line.differ, box: box(step.titleBox.left, top, line.width, FLOW.lineHeight) };
        top += FLOW.lineHeight;
        wordBoxes.push({ owner: step.slug, box: placedLine.box });
        return placedLine;
      });
      const start = { x: step.x + CLEAR, y: step.y };
      const end = { x: gx - FLOW.gateTip - FLOW.gap, y: step.y };
      const { body, head } = withHead(sample(start, [{ kind: 'line', to: end }]));
      gates.push({ step: step.slug, slug: said.slug, title: said.title, x: gx, y: step.y, lines: placedLines, lead: { d: pathData(body), start, end, head } });
      const mark: MarkPlace = { id: `${step.slug}#gate`, kind: 'gate', x: gx, y: step.y };
      marks.push(mark);
      gateOf.set(step.slug, mark);
      step.extent = unionBox([step.extent, box(gx - FLOW.gateTip, step.y - FLOW.gateTip, 2 * FLOW.gateTip, 2 * FLOW.gateTip), ...placedLines.map((line) => line.box)]);
    }

    // Arrows: their ends, then the ports on each mark's sides, then one curve each.
    const planned: Planned[] = [];
    flow.arrows.forEach((arrow, index) => {
      const fromStep = stepBySlug.get(arrow.from);
      const target = stepBySlug.get(arrow.to);
      const route = kinds.get(index);
      if (!fromStep || !target || !route) return;
      planned.push({ index, arrow, source: gateOf.get(arrow.from) ?? marks.find((mark) => mark.id === arrow.from)!, fromStep, target, route });
    });
    const pairOf = (entry: Planned) => `${entry.arrow.from}>${entry.arrow.to}`;
    // A side's ports: a level arrow on the mark's own line, the rest spread above and below it; two
    // arrows between the same two marks share their ports and part at mid-span instead.
    const exitDy = new Map<number, number>();
    const entryDy = new Map<number, number>();
    const fanOut = (group: Planned[], heading: (entry: Planned) => number, into: Map<number, number>) => {
      const slots = [...new Map(group.map((entry) => [pairOf(entry), entry])).values()].sort((a, b) => heading(a) - heading(b) || a.index - b.index);
      const level = slots.findIndex((entry) => heading(entry) === 0);
      const centre = level >= 0 ? level : (slots.length - 1) / 2;
      const dyOf = new Map(slots.map((entry, order) => [pairOf(entry), (order - centre) * FLOW.fan]));
      for (const entry of group) into.set(entry.index, dyOf.get(pairOf(entry))!);
    };
    const bySource = new Map<string, Planned[]>();
    const byTarget = new Map<string, Planned[]>();
    for (const entry of planned) {
      if (entry.route === 'arc') continue;
      bySource.set(entry.source.id, [...(bySource.get(entry.source.id) ?? []), entry]);
      byTarget.set(entry.target.slug, [...(byTarget.get(entry.target.slug) ?? []), entry]);
    }
    for (const group of bySource.values()) fanOut(group, (entry) => (entry.route === 'return' ? 2 : Math.sign(entry.target.y - entry.fromStep.y)), exitDy);
    for (const group of byTarget.values()) fanOut(group, (entry) => (entry.route === 'return' ? 2 : Math.sign(entry.fromStep.y - entry.target.y)), entryDy);
    const partOf = new Map<number, number>();
    const pairs = new Map<string, Planned[]>();
    for (const entry of planned) pairs.set(pairOf(entry), [...(pairs.get(pairOf(entry)) ?? []), entry]);
    for (const group of pairs.values()) group.forEach((entry, order) => partOf.set(entry.index, (order - (group.length - 1) / 2) * 2 * FLOW.part));

    const clearPath = (points: readonly Point[], own: ReadonlySet<string>) => points.every((point) =>
      marks.every((mark) => distanceToMark(point, mark) >= (own.has(mark.id) ? FLOW.gap - 0.01 : FLOW.gap + FLOW.clear))
      && wordBoxes.every((word) => distanceToBox(point, word.box) >= FLOW.clear));

    const arrowsDrawn: Array<Omit<ArrowPlace, 'label'>> = planned.map((entry) => {
      const { source, target, fromStep } = entry;
      const targetMark: MarkPlace = { id: target.slug, kind: 'step', x: target.x, y: target.y };
      const part = partOf.get(entry.index) ?? 0;
      let start: Point;
      let end: Point;
      let shapes: Piece[][];
      let fallback: Piece[][] = [];
      if (entry.route === 'arc') {
        start = portToward(source, { x: Math.SQRT1_2, y: -Math.SQRT1_2 });
        end = portToward(targetMark, { x: -Math.SQRT1_2, y: -Math.SQRT1_2 });
        // Over every mark it passes, and every goal set above one.
        const passed = steps.filter((step) => step.row === fromStep.row && step.column > fromStep.column && step.column < target.column);
        const ceiling = Math.min(...passed.map((step) => Math.min(step.y - CLEAR, ...step.goals.map((goal) => goal.box.top))));
        const peak = Math.max(rowPlaces[fromStep.row]!.top + 6, ceiling - FLOW.clear - 6) + part;
        const control = (peak - 0.125 * (start.y + end.y)) / 0.75;
        shapes = [0.12, 0.25, 0.04].map((share) => {
          const reachX = (end.x - start.x) * share;
          return [{ kind: 'cubic', c1: { x: start.x + reachX, y: control }, c2: { x: end.x - reachX, y: control }, to: end }];
        });
      } else {
        start = sidePort(source, 1, exitDy.get(entry.index) ?? 0);
        end = sidePort(targetMark, -1, entryDy.get(entry.index) ?? 0);
        const dx = end.x - start.x;
        if (entry.route === 'return') {
          // One arc under the row: below every word between its two ends.
          const lo = Math.min(start.x, end.x) - 60;
          const hi = Math.max(start.x, end.x) + 60;
          const firstRow = Math.min(fromStep.row, target.row);
          const lastRow = Math.max(fromStep.row, target.row);
          const bandTop = rowPlaces[firstRow]!.top;
          const bandBottom = rowPlaces[lastRow]!.top + rowPlaces[lastRow]!.height;
          let floor = Math.max(start.y, end.y) + FLOW.radius + 10;
          for (const word of wordBoxes) if (word.box.right > lo && word.box.left < hi && word.box.top >= bandTop && word.box.bottom <= bandBottom) floor = Math.max(floor, word.box.bottom + FLOW.clear + 8);
          // Right past its own words, down under them, back left and up into the left of its target:
          // two halves of one arc that meet level at its lowest point.
          const near = wordBoxes.filter((word) => word.box.top >= bandTop && word.box.bottom <= bandBottom && word.box.right > start.x - 40 && word.box.left < start.x + 40);
          const wordsRight = Math.max(start.x, ...near.map((word) => word.box.right));
          shapes = [];
          for (const [out, back] of RETURN_REACH) {
            const turn = Math.max(start.x + out, wordsRight + 16 + out / 3);
            const bottom = floor + part;
            const corner = { x: Math.min(wordsRight, turn - 24), y: bottom };
            const rise = { x: Math.max(end.x - back / 3, Math.min(corner.x - 1, end.x + back)), y: bottom };
            shapes.push([
              { kind: 'cubic', c1: { x: turn, y: start.y }, c2: { x: turn, y: bottom }, to: corner },
              { kind: 'line', to: rise },
              { kind: 'cubic', c1: { x: end.x - back, y: bottom }, c2: { x: end.x - back, y: end.y }, to: end },
            ]);
          }
          fallback = [];
        } else if (entry.route === 'straight' && Math.abs(start.y - end.y) < 0.01 && part === 0) {
          shapes = [[{ kind: 'line', to: end }]];
        } else {
          const handles = entry.route === 'straight' ? [[0.5, 0.5] as [number, number]] : CURVE_HANDLES;
          shapes = handles.map(([out, back]) => [{ kind: 'cubic', c1: { x: start.x + dx * out, y: start.y + part }, c2: { x: end.x - dx * back, y: end.y + part }, to: end }]);
          // When no single S finds room, two halves of one that meet level at a point in the room
          // between two rows' words, or above a row's marks.
          fallback = [];
          const firstRow = Math.min(fromStep.row, target.row);
          const lastRow = Math.max(fromStep.row, target.row);
          const levels: number[] = [];
          for (let row = firstRow; row <= lastRow; row += 1) {
            const place = rowPlaces[row]!;
            levels.push(place.top + 6, place.top + (place.markY - place.top) * 0.45, place.top + place.height - 8);
          }
          // Where it turns: along the way, or in the room just before a column between its ends.
          const turns = [0.5, 0.35, 0.65, 0.2, 0.8].map((share) => start.x + dx * share);
          for (let column = fromStep.column + 1; column <= target.column; column += 1) turns.push(lefts[column]! - FLOW.apart / 2);
          for (const level of levels) {
            for (const turnX of turns) {
              if (turnX <= start.x + 8 || turnX >= end.x - 8) continue;
              const middle = { x: turnX, y: level + part };
              for (const [out, back] of [[0.5, 0.5], [0.9, 0.2]] as const) {
                const first = middle.x - start.x;
                const second = (end.x - middle.x) * 0.5;
                fallback.push([
                  { kind: 'cubic', c1: { x: start.x + first * out, y: start.y + part }, c2: { x: middle.x - first * back, y: middle.y }, to: middle },
                  { kind: 'cubic', c1: { x: middle.x + second, y: middle.y }, c2: { x: end.x - second, y: end.y + part }, to: end },
                ]);
              }
            }
          }
        }
      }
      const own = new Set([source.id, fromStep.slug, target.slug]);
      const first = sample(start, shapes[0]!);
      // The shortest curve that finds room: a single one first, two halves only when none does.
      const shortest = (options: readonly Piece[][]) => {
        let best: Point[] | undefined;
        let bestLength = Infinity;
        for (const pieces of options) {
          const candidate = sample(start, pieces);
          const length = pathLength(candidate);
          if (length < bestLength && clearPath(candidate, own)) {
            best = candidate;
            bestLength = length;
          }
        }
        return best;
      };
      let points = shortest(shapes) ?? shortest(fallback);
      if (!points) {
        points = first;
        if (entry.route !== 'return') {
          // Room is wanted somewhere along the way: every gap it crosses widens a little.
          for (let column = fromStep.column + 1; column <= target.column; column += 1) crowd(column);
        }
      }
      const { body, head } = withHead(points);
      return { index: entry.index, arrow: entry.arrow, from: entry.arrow.from, to: entry.arrow.to, route: entry.route, d: pathData(body), points, start, end, head, length: pathLength(points) };
    });

    // Labels: each condition whole, wrapped, centred on its arrow at the first place along it where
    // its box meets no mark, no word, no label placed before it and no other arrow.
    const placedLabels: Box[] = [];
    const arrows: ArrowPlace[] = arrowsDrawn.map((arrow) => {
      const condition = arrow.arrow.conditions[0];
      if (!condition) return { ...arrow, label: null };
      const lines = wrapText(condition.if, FLOW.labelWidth, 'label', measure);
      const width = Math.max(...lines.map((line) => measure(line, 'label'))) + 2 * FLOW.labelPad;
      const tall = lines.length * FLOW.labelLine + 4;
      const areaAt = (centre: Point) => box(centre.x - width / 2, centre.y - tall / 2, width, tall);
      const fits = (area: Box) =>
        marks.every((mark) => distanceToBox(mark, area) > FLOW.radius + 2)
        && wordBoxes.every((word) => !boxesOverlap(word.box, area))
        && placedLabels.every((label) => !boxesOverlap(label, area))
        && arrowsDrawn.every((other) => other.index === arrow.index || other.points.every((point) => distanceToBox(point, area) > 2));
      let chosen: { centre: Point; area: Box } | null = null;
      for (const fraction of LABEL_AT) {
        const centre = pointAlong(arrow.points, arrow.length * fraction);
        const area = areaAt(centre);
        if (fits(area)) {
          chosen = { centre, area };
          break;
        }
      }
      if (!chosen) {
        const centre = pointAlong(arrow.points, arrow.length / 2);
        chosen = { centre, area: areaAt(centre) };
        const target = steps.find((step) => step.slug === arrow.to);
        if (target && arrow.route !== 'return') crowd(target.column);
      }
      placedLabels.push(chosen.area);
      return { ...arrow, label: { text: condition.if, lines, basis: condition.basis, x: chosen.centre.x, y: chosen.centre.y, box: chosen.area } };
    });

    const right = Math.max(
      reach(lefts),
      ...wordBoxes.map((word) => word.box.right + FLOW.edge),
      ...placedLabels.map((label) => label.right + FLOW.edge),
      ...arrows.flatMap((arrow) => arrow.points.map((point) => point.x + FLOW.edge)),
    );
    return { geometry: { width: Math.ceil(right), height, rows: rowPlaces, steps, arrows, gates, marks, words: wordBoxes }, crowded };
  }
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
