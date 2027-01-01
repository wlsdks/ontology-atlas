import type { Basis, FlowArrow, FlowStep, ProcessFlow } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

/**
 * One process's flow as pixels: rows of doers top to bottom, steps left to right by their layer,
 * arrows between them, the gates on the way out of a step, and every word the drawing sets, each
 * in a box. Order, rows, layers, marks and counts are the answer's (`organization_flow`); this
 * file only places them, because the sizes of words are the browser's.
 *
 * It is built by construction, never searched. `settleFlow` runs once per process and type: it
 * measures each word set once, wraps each condition with at most a handful of greedy passes,
 * gives each arrow one fixed shape and its lanes, sizes columns, gaps and rows to what they hold,
 * draws, and checks each piece only against what stands in the columns it spans. Its work is
 * linear in steps plus arrows, times the columns one arrow spans and the few things one column
 * holds; nothing repeats when something does not fit. `spreadFlow` moves the settled drawing
 * into a window's width by arithmetic, so a resize measures nothing.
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
  /** Room under a row's lowest words and lanes. */
  below: 20,
  /** The most a gap between two columns gains to fill a wide window. */
  spread: 200,
  /** The drawing's margin at its left and right. */
  edge: 28,
  /** The widest a step's words are set before they are cut. */
  slotMax: 236,
  titleHeight: 18,
  lineHeight: 16,
  chipHeight: 20,
  chipPad: 7,
  chipGap: 6,
  /** A goal's line above a step. */
  labelHeight: 16,
  /** A condition wraps at this width and never cuts. */
  labelWidth: 132,
  labelLine: 15,
  labelPad: 5,
  headLength: 7,
  headHalfWidth: 3.4,
  /** How far apart two arrows leaving or entering one side of a mark start. */
  fan: 11,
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
  /** Its title wrapped at the step's word width; its due day or past due stands on a line under them. */
  lines: string[];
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
  /** Its pieces from `start`, each a line or one cubic: the fixed shape it was drawn from. */
  pieces: Piece[];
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
  /** The caption over the steps whose order is not stated, set apart after the ordered ones; `null` when every step is ordered. */
  unordered: { text: string; box: Box } | null;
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
export type Piece = { kind: 'line'; to: Point } | { kind: 'cubic'; c1: Point; c2: Point; to: Point };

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
  gates: Array<{ slug: string; title: string; lines: Array<Omit<GateLine, 'box'> & { width: number }> }>;
  commitments: Array<{ slug: string; title: string; lines: string[]; dueLine: boolean; pastDue: boolean; due: string | null; width: number; about: string }>;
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
  /** The caption over the steps whose order no `then` states. */
  orderNotStated: string;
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
      differ: step.takesDiffer,
      width: CLOCK + 6 + takesValues.reduce((sum, value) => sum + SAMPLE + 6 + measure(value.value, 'label') + 10, 0) + (step.takesDiffer ? DIFFERS : 0),
    };
  // Every decision the step needs, in the answer's order, each its own gate.
  const gates = flow.gates.filter((entry) => entry.step === step.slug).map((need) => {
    const lines = [
      { kind: 'title' as const, text: fitText(need.title, room - 16, 'label', measure), bases: [] as Basis[], differ: false },
      ...need.thresholds.map((threshold) => ({ kind: 'threshold' as const, text: fitText(threshold.value, room - SAMPLE - 6 - DIFFERS - 6, 'label', measure), bases: threshold.bases, differ: need.thresholdsDiffer })),
      ...(need.decidedBy.length > 0
        ? [{ kind: 'decider' as const, text: fitText(words.decides(need.decidedBy.map((who) => who.title).join(', ')), room - SAMPLE - 6 - DIFFERS - 6, 'label', measure), bases: need.decidedBy.flatMap((who) => who.bases), differ: need.decidedByDiffers }]
        : []),
    ].map((line) => ({ ...line, width: (line.kind === 'title' ? 16 : SAMPLE + 6) + measure(line.text, 'label') + (line.differ ? 6 + DIFFERS : 0) }));
    // Every line of a gate as wide as its widest, so the differs marks stand in one column at their right.
    const widest = Math.max(...lines.map((line) => line.width));
    for (const line of lines) line.width = widest;
    return { slug: need.slug, title: need.title, lines };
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
  const ownWidth = Math.max(
    measure(title, 'title'),
    chipsWidth,
    takes?.width ?? 0,
    ...gates.flatMap((gate) => gate.lines.map((line) => line.width)),
    ...goals.map((goal) => goal.width),
    2 * FLOW.radius + gates.length * (FLOW.gateLead + 2 * FLOW.gateTip),
  );
  // A commitment hangs under the step's own words and wraps at their width, never past it:
  // a line under a step that grew its column is what pushed the drawing past its pane.
  const wrapAt = Math.max(ownWidth, COMMITMENT_MIN);
  const systems = new Set(step.systems.map((system) => system.slug));
  const commitments = flow.commitments
    .filter((commitment) => commitment.about === step.slug || systems.has(commitment.about))
    .map((commitment) => {
      // The title wrapped at the step's word width, the due day or past due on a line of its own.
      const said = commitment.pastDue ? words.pastDue : commitment.due ? words.due(commitment.due) : '';
      // It hangs under the chip it is about, so it wraps in what is left of the width from there.
      const about = chips.findIndex((chip) => chip.slug === commitment.about);
      const offset = chips.slice(0, Math.max(0, about)).reduce((sum, chip) => sum + chip.width + FLOW.chipGap, 0);
      const lines = wrapText(commitment.title, wrapAt - offset - 16, 'label', measure);
      const due = said ? fitText(said, wrapAt - offset - 16, 'label', measure) : '';
      const width = offset + 16 + Math.max(...lines.map((line) => measure(line, 'label')), due ? measure(due, 'label') : 0);
      return { slug: commitment.slug, title: commitment.title, lines, dueLine: due !== '', pastDue: commitment.pastDue, due: commitment.due, about: commitment.about, width };
    });
  const width = Math.max(ownWidth, ...commitments.map((commitment) => commitment.width));
  return { title, chips, takes, gates, commitments, goals, width };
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
  if (said.gates.length > 0) height += 6 + said.gates.reduce((sum, gate) => sum + gate.lines.length, 0) * FLOW.lineHeight;
  if (said.commitments.length > 0) height += 8 + said.commitments.reduce((sum, entry) => sum + (entry.lines.length + (entry.dueLine ? 1 : 0)) * FLOW.lineHeight, 0);
  return height;
}

/** How far a step's goals reach above its mark's centre. */
function goalsAbove(said: StepWords): number {
  if (said.goals.length === 0) return 0;
  return FLOW.radius + 10 + said.goals.reduce((sum, goal) => sum + (goal.detail ? 2 : 1) * FLOW.labelHeight + 4, 0);
}

/**
 * `text` in lines no wider than `width`, broken between words, greedily; a word wider than that
 * breaks between its characters. With more than one line it tries at most `EVEN_TRIES` narrower
 * widths for lines of about one length, keeping the line count. No recursion: a handful of passes
 * over the words, each measuring every word once.
 */
export function wrapText(text: string, width: number, font: FlowFont, measure: MeasureText): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const greedy = (room: number): string[] => {
    const lines: string[] = [];
    let line = '';
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (!line || measure(next, font) <= room) {
        line = next;
        continue;
      }
      lines.push(line);
      line = word;
    }
    if (line) lines.push(line);
    // A word wider than the room, as in a language written without spaces, breaks between its characters.
    return lines.flatMap((entry) => (entry.includes(' ') || measure(entry, font) <= room ? [entry] : breakWord(entry, room, font, measure)));
  };
  const lines = greedy(width);
  if (lines.length < 2) return lines.length > 0 ? lines : [''];
  const longest = Math.max(...lines.map((line) => measure(line, font)));
  let best = lines;
  for (let attempt = 1; attempt <= EVEN_TRIES; attempt += 1) {
    const even = greedy(longest - (attempt * longest) / (2 * EVEN_TRIES));
    if (even.length !== lines.length) break;
    best = even;
  }
  return best;
}

/** `word` in pieces no wider than `room`, broken between characters: one measure a character. */
function breakWord(word: string, room: number, font: FlowFont, measure: MeasureText): string[] {
  const pieces: string[] = [];
  let piece = '';
  for (const character of Array.from(word)) {
    if (piece && measure(piece + character, font) > room) {
      pieces.push(piece);
      piece = character;
    } else {
      piece += character;
    }
  }
  if (piece) pieces.push(piece);
  return pieces;
}

const EVEN_TRIES = 4;

const unionBox = (boxes: readonly Box[]): Box => ({
  left: Math.min(...boxes.map((entry) => entry.left)),
  top: Math.min(...boxes.map((entry) => entry.top)),
  right: Math.max(...boxes.map((entry) => entry.right)),
  bottom: Math.max(...boxes.map((entry) => entry.bottom)),
});

/** A point that moves with one column when the columns spread: `at` is its column (a gap moves with the column on its left; -1 is the margin). */
interface Anchored extends Point {
  at: number;
}

type AnchoredPiece = { kind: 'line'; to: Anchored } | { kind: 'cubic'; c1: Anchored; c2: Anchored; to: Anchored };

interface SettledArrow {
  index: number;
  arrow: FlowArrow;
  route: ArrowRoute;
  start: Anchored;
  pieces: AnchoredPiece[];
  label: { text: string; lines: string[]; basis: Basis; box: Box; at: number } | null;
}

interface SettledStep {
  place: StepPlace;
  gates: GatePlace[];
}

/** What settling a process cost, for the tests to bound. */
export interface SettleWork {
  /** Each test of one piece of an arrow against one mark or box near it. */
  checks: number;
  /** Pieces that came nearer a mark or a word than the drawing allows; none by construction. */
  blocked: number;
}

/** A process settled once: every place at the columns' closest positions, each tied to the column it moves with. */
export interface SettledFlow {
  columns: number;
  /** The compact drawing's width. */
  width: number;
  height: number;
  rows: FlowRowPlace[];
  steps: SettledStep[];
  arrows: SettledArrow[];
  work: SettleWork;
  unordered: { text: string; box: Box; at: number } | null;
}

/** Lanes in one gap stand this far apart. */
const LANE = 10;
/** How far an S or a turn reaches either side of its lane. */
const SPAN = 14;
/** The least gap between two columns, and the room either side of what a gap holds. */
const GAP_MIN = 44;
const GAP_PAD = 10;
/** A skip or return lane's height in its row. */
const ROW_LANE = 12;
/** How far a mark's ports fan either side of its line. */
const FAN_REACH = FLOW.radius + FLOW.gap - 3;
/** The narrowest a commitment under a step wraps at, so a short title does not stack it one word a line. */
const COMMITMENT_MIN = 120;
/** The extra gap before the steps whose order is not stated, and the band their caption takes above the rows. */
const GROUP_GAP = 40;
const CAPTION_ROOM = 24;
/** Points each curved piece is checked at. */
const CURVE_CHECKS = 12;

/** Air between an arrow and its condition. */
const LABEL_AIR = 6;

/**
 * Where a condition stands against its arrow: over its level run in its row's lane; where it turns
 * into its target's row, in the cell left of the turn that no step holds; or where it leaves its
 * source, over the top arrow and under the bottom one. Arrows part from their source one at a time,
 * the outermost first, so one between stands past the lane where its outer neighbour parted.
 */
type Seat = 'lane' | 'turn' | 'over' | 'under';

/**
 * Where a lane's ends and the conditions stand in the rows, as one number: five per row, top to
 * bottom its skip lane, the conditions over its arrows, its marks' line, the conditions under its
 * arrows, its return lane.
 */
const LEVEL = { skip: 0, over: 1, port: 2, under: 3, return: 4 } as const;
const levelOf = (row: number, at: keyof typeof LEVEL) => row * 5 + LEVEL[at];

/**
 * Settles `flow` once, by construction, as layered flow drawings are made. Columns are the
 * answer's layers (two steps of one layer in one row stand side by side) and rows its doers' rows.
 * Each arrow takes one fixed shape: straight along its row; an S down or up a lane of the gap
 * right of its source; an arc up through its row's skip lane, or through its target's row's
 * when that row is taken on the way; a turn down through its row's return lane and up again in the
 * gap left of its target. A condition stands against its own arrow, where no other runs between them
 * (`Seat`). Room is reserved, never searched: a gap is as wide as its lanes plus the part of its
 * conditions reaching past the column, a lane starting right of each condition it passes; a row is
 * as tall as its words, its conditions and its lanes.
 *
 * Work, bounded and counted: each word set measured once, each condition at most
 * `EVEN_TRIES + 1` passes over its words; one pass gives arrows their lanes, one sizes columns,
 * gaps and rows, one draws each arrow from its shape. The check pass tests each piece only
 * against the marks and words of the columns it spans, its rows when it runs level: about steps
 * plus arrows times the columns an arrow spans times the few things standing in one column.
 * Nothing repeats on failure. A resize never comes back here: `spreadFlow` moves the result.
 */
export function settleFlow(flow: ProcessFlow, measure: MeasureText, words: FlowWords): SettledFlow {
  const work: SettleWork = { checks: 0, blocked: 0 };
  const several = processBases(flow).length > 1;
  const held = new Set(flow.steps.map((step) => step.row));
  const rows = flow.rows.filter((row) => held.has(row?.slug ?? null));
  const rowIndex = new Map(rows.map((row, index) => [row?.slug ?? null, index]));
  const rowOf = (step: FlowStep) => rowIndex.get(step.row) ?? 0;

  // Columns: each layer as many columns wide as the most steps it puts in one row.
  const layers = [...new Set(flow.steps.map((step) => step.layer))].sort((a, b) => a - b);
  const subIndex = new Map<string, number>();
  const firstColumn = new Map<number, number>();
  let columns = 0;
  for (const layer of layers) {
    const perRow = new Map<number, number>();
    for (const step of flow.steps) {
      if (step.layer !== layer) continue;
      const taken = perRow.get(rowOf(step)) ?? 0;
      subIndex.set(step.slug, taken);
      perRow.set(rowOf(step), taken + 1);
    }
    firstColumn.set(layer, columns);
    columns += Math.max(1, ...perRow.values());
  }
  const columnOf = (step: FlowStep) => (firstColumn.get(step.layer) ?? 0) + (subIndex.get(step.slug) ?? 0);
  const stepWords = new Map(flow.steps.map((step) => [step.slug, wordsOf(flow, step, measure, words, several)]));
  const bySlug = new Map(flow.steps.map((step) => [step.slug, step]));
  const heldAt = rows.map(() => new Set<number>());
  for (const step of flow.steps) heldAt[rowOf(step)]!.add(columnOf(step));
  /** Whether `row` holds no step from column `from` through `to`, both included. */
  const rowFree = (row: number, from: number, to: number) => {
    for (let column = from; column <= to; column += 1) if (heldAt[row]!.has(column)) return false;
    return true;
  };

  // Each arrow's shape, lanes and condition: one pass.
  interface Lane { plan: number; low: number; high: number }
  interface Plan {
    index: number;
    arrow: FlowArrow;
    from: FlowStep;
    to: FlowStep;
    route: ArrowRoute;
    out: Lane | null;
    into: Lane | null;
    rowLane: number;
    laneRow: number;
    label: { text: string; lines: string[]; basis: Basis; width: number; height: number; seat: Seat; left: number } | null;
  }
  const outLanes = new Map<number, Lane[]>();
  const inLanes = new Map<number, Lane[]>();
  const lane = (lanes: Map<number, Lane[]>, gap: number, plan: number, a: number, b: number): Lane => {
    const taken = { plan, low: Math.min(a, b), high: Math.max(a, b) };
    lanes.set(gap, [...(lanes.get(gap) ?? []), taken]);
    return taken;
  };
  const skipLanes = rows.map(() => 0);
  const returnLanes = rows.map(() => 0);
  const plans: Plan[] = [];
  flow.arrows.forEach((arrow, index) => {
    const from = bySlug.get(arrow.from);
    const to = bySlug.get(arrow.to);
    if (!from || !to || from.slug === to.slug) return;
    const fromColumn = columnOf(from);
    const toColumn = columnOf(to);
    const fromRow = rowOf(from);
    const toRow = rowOf(to);
    const plan: Plan = { index, arrow, from, to, route: 'straight', out: null, into: null, rowLane: -1, laneRow: fromRow, label: null };
    const order = plans.length;
    if (arrow.returns || toColumn <= fromColumn) {
      plan.route = 'return';
      plan.rowLane = returnLanes[fromRow]!;
      returnLanes[fromRow] = plan.rowLane + 1;
      plan.out = lane(outLanes, fromColumn, order, levelOf(fromRow, 'port'), levelOf(fromRow, 'return'));
      plan.into = lane(inLanes, toColumn - 1, order, levelOf(fromRow, 'return'), levelOf(toRow, 'port'));
    } else if (fromRow === toRow && rowFree(fromRow, fromColumn + 1, toColumn - 1)) {
      plan.route = 'straight';
    } else if (fromRow === toRow) {
      plan.route = 'arc';
      plan.rowLane = skipLanes[fromRow]!;
      skipLanes[fromRow] = plan.rowLane + 1;
      plan.out = lane(outLanes, fromColumn, order, levelOf(fromRow, 'port'), levelOf(fromRow, 'skip'));
      plan.into = lane(inLanes, toColumn - 1, order, levelOf(fromRow, 'skip'), levelOf(fromRow, 'port'));
    } else if (rowFree(toRow, fromColumn, toColumn - 1)) {
      plan.route = 'curve';
      plan.out = lane(outLanes, fromColumn, order, levelOf(fromRow, 'port'), levelOf(toRow, 'port'));
    } else {
      // The target's row is taken on the way: the arrow crosses over in that row's skip lane.
      plan.route = 'curve';
      plan.laneRow = toRow;
      plan.rowLane = skipLanes[toRow]!;
      skipLanes[toRow] = plan.rowLane + 1;
      plan.out = lane(outLanes, fromColumn, order, levelOf(fromRow, 'port'), levelOf(toRow, 'skip'));
      plan.into = lane(inLanes, toColumn - 1, order, levelOf(toRow, 'skip'), levelOf(toRow, 'port'));
    }
    const condition = arrow.conditions[0];
    if (condition) {
      const lines = wrapText(condition.if, FLOW.labelWidth, 'label', measure);
      const width = Math.max(...lines.map((line) => measure(line, 'label'))) + 2 * FLOW.labelPad;
      plan.label = { text: condition.if, lines, basis: condition.basis, width, height: lines.length * FLOW.labelLine + 4, seat: 'over', left: 0 };
    }
    plans.push(plan);
  });

  // Ports: a level arrow on the mark's own line, the rest spread above and below it in the order
  // they head; two arrows between the same two marks share their ports.
  const pairOf = (plan: Plan) => `${plan.arrow.from}>${plan.arrow.to}`;
  const headingOut = (plan: Plan) => (plan.route === 'return' ? 2 : plan.route === 'arc' ? -2 : plan.route === 'curve' ? Math.sign(rowOf(plan.to) - rowOf(plan.from)) : 0);
  const headingIn = (plan: Plan) => (plan.route === 'return' ? 2 : plan.route === 'arc' || (plan.route === 'curve' && plan.into) ? -2 : Math.sign(rowOf(plan.from) - rowOf(plan.to)));
  const exitDy = new Map<number, number>();
  const entryDy = new Map<number, number>();
  const fan = (groups: Map<string, Plan[]>, heading: (plan: Plan) => number, into: Map<number, number>) => {
    for (const group of groups.values()) {
      const slots = [...new Map(group.map((plan) => [pairOf(plan), plan])).values()].sort((a, b) => heading(a) - heading(b) || a.index - b.index);
      const level = slots.findIndex((plan) => heading(plan) === 0);
      const centre = level >= 0 ? level : (slots.length - 1) / 2;
      const spread = Math.min(FLOW.fan, slots.length > 1 ? (2 * FAN_REACH) / (slots.length - 1) : FLOW.fan);
      const dyOf = new Map(slots.map((plan, order) => [pairOf(plan), Math.max(-FAN_REACH, Math.min(FAN_REACH, (order - centre) * spread))]));
      for (const plan of group) into.set(plan.index, dyOf.get(pairOf(plan))!);
    }
  };
  const bySource = new Map<string, Plan[]>();
  const byTarget = new Map<string, Plan[]>();
  for (const plan of plans) {
    bySource.set(plan.from.slug, [...(bySource.get(plan.from.slug) ?? []), plan]);
    byTarget.set(plan.to.slug, [...(byTarget.get(plan.to.slug) ?? []), plan]);
  }
  fan(bySource, headingOut, exitDy);
  fan(byTarget, headingIn, entryDy);

  // Sizes: one pass. Within a column everything is measured from its left edge.
  const columnWidth = Array.from({ length: columns }, (): number => 2 * FLOW.radius);
  for (const step of flow.steps) columnWidth[columnOf(step)] = Math.max(columnWidth[columnOf(step)]!, stepWords.get(step.slug)!.width);
  /** A column the arrow's level run passes, or -1: a return runs under its own source, the others start past it. */
  const runColumn = (plan: Plan) => {
    if (plan.route === 'return') return columnOf(plan.from);
    const passed = columnOf(plan.from) + 1;
    return plan.rowLane >= 0 && passed < columnOf(plan.to) ? passed : -1;
  };
  for (const plan of plans) {
    const column = runColumn(plan);
    if (!plan.label || column < 0) continue;
    plan.label.seat = 'lane';
    columnWidth[column] = Math.max(columnWidth[column]!, plan.label.width);
  }
  // Where a source's conditions start, from its column's left: past its mark, its gates and its goals.
  const labelStart = (step: FlowStep) => {
    const said = stepWords.get(step.slug)!;
    const gates = said.gates.length;
    const marks = gates === 0 ? 2 * FLOW.radius : 2 * FLOW.radius + gates * (FLOW.gateLead + 2 * FLOW.gateTip);
    return Math.max(marks, ...said.goals.map((goal) => goal.width)) + 8;
  };
  // Each gap filled from its left: an arrow's condition, then its lane, the outermost arrow of every source first.
  interface Leaving { plan: Plan; depth: number }
  const leaving = new Map<number, Leaving[]>();
  const rowsCrossed = (plan: Plan) => Math.abs(rowOf(plan.to) - rowOf(plan.from));
  const passes = (passing: Lane, level: number) => passing.low < level && passing.high > level;
  const turning: Plan[] = [];
  for (const group of bySource.values()) {
    const fanned = [...group].sort((a, b) => exitDy.get(a.index)! - exitDy.get(b.index)! || a.index - b.index);
    const ups = fanned.filter((plan) => headingOut(plan) < 0).length;
    const last = fanned.length - 1;
    const column = columnOf(fanned[0]!.from);
    const held = leaving.get(column) ?? [];
    fanned.forEach((plan, order) => {
      const heading = headingOut(plan);
      const isUnder = order > 0 && (heading > 0 || (heading === 0 && order === last));
      if (plan.label && plan.label.seat !== 'lane' && isUnder) plan.label.seat = 'under';
      if (plan.label && plan.label.seat !== 'lane' && order > 0 && plan.route === 'curve' && !plan.into) turning.push(plan);
      held.push({ plan, depth: heading < 0 ? order : heading > 0 ? last - order : isUnder ? 0 : ups });
    });
    leaving.set(column, held);
  }
  // A cell holds one condition, no level arrow runs through it, and no lane stands between it and its own turn.
  const runsThrough = new Set<string>();
  for (const plan of plans) {
    if (plan.route !== 'straight' && (plan.route !== 'curve' || plan.into)) continue;
    for (let column = columnOf(plan.from) + 1; column < columnOf(plan.to); column += 1) runsThrough.add(`${rowOf(plan.to)}:${column}`);
  }
  const turnsIn = new Map<number, Plan[]>();
  for (const plan of turning.sort((a, b) => rowsCrossed(a) - rowsCrossed(b) || a.index - b.index)) {
    const column = columnOf(plan.from);
    const row = rowOf(plan.to);
    const taken = turnsIn.get(column) ?? [];
    if (runsThrough.has(`${row}:${column}`) || taken.some((other) => rowOf(other.to) === row || passes(other.out!, levelOf(row, 'port')))) continue;
    plan.label!.seat = 'turn';
    turnsIn.set(column, [...taken, plan]);
  }
  /** From each gap's column's left: its lanes, and how far its lanes and its conditions reach. */
  const laneAt = new Map<Lane, number>();
  const gapReach = new Map<number, { lanes: number; labels: number }>();
  for (let gap = -1; gap < columns; gap += 1) {
    const width = gap < 0 ? 0 : columnWidth[gap]!;
    const placedLanes: Array<{ lane: Lane; x: number }> = [];
    const placedLabels: Array<{ level: number; right: number }> = [];
    let next = width + GAP_PAD + SPAN;
    const putLane = (added: Lane, least = 0) => {
      const x = Math.max(next, least, ...placedLabels.filter((label) => passes(added, label.level)).map((label) => label.right + GAP_PAD + SPAN));
      next = x + LANE;
      placedLanes.push({ lane: added, x });
      laneAt.set(added, x);
    };
    for (const plan of turnsIn.get(gap) ?? []) {
      const label = plan.label!;
      // The turn swings `SPAN` past its lane, so the words may reach the lane itself.
      putLane(plan.out!, label.width);
      label.left = laneAt.get(plan.out!)! - label.width;
      placedLabels.push({ level: levelOf(rowOf(plan.to), 'port'), right: label.left + label.width });
    }
    for (const { plan } of (leaving.get(gap) ?? []).sort((a, b) => a.depth - b.depth || a.plan.index - b.plan.index)) {
      const label = plan.label;
      if (label?.seat === 'turn') continue;
      if (label && label.seat !== 'lane') {
        const level = levelOf(rowOf(plan.from), label.seat);
        const from = label.seat === 'over' ? labelStart(plan.from) : width + GAP_PAD;
        label.left = Math.max(from, ...placedLanes.filter((placed) => passes(placed.lane, level)).map((placed) => placed.x + SPAN + LABEL_AIR));
        placedLabels.push({ level, right: label.left + label.width });
      }
      if (plan.out) putLane(plan.out);
    }
    // In lanes stand right of every condition and out lane, each in the order its arrow came.
    for (const entry of inLanes.get(gap) ?? []) putLane(entry);
    gapReach.set(gap, { lanes: placedLanes.length > 0 ? next - LANE + SPAN : width, labels: Math.max(width, ...placedLabels.map((label) => label.right)) });
  }
  const gapWidth = (gap: number) => {
    const width = gap < 0 ? 0 : columnWidth[gap]!;
    const reach = gapReach.get(gap)!;
    const held = Math.max(reach.labels + GAP_PAD, reach.lanes > width ? reach.lanes + GAP_PAD : 0) - width;
    // The steps whose order is not stated stand apart: the gap before them is wider.
    const apart = gap >= 0 && gap === firstUnordered - 1 ? GROUP_GAP : 0;
    return Math.max(gap === columns - 1 || gap < 0 ? FLOW.edge : GAP_MIN, held) + apart;
  };
  const unorderedColumns = flow.steps.filter((step) => step.number === null).map(columnOf);
  const firstUnordered = unorderedColumns.length > 0 ? Math.min(...unorderedColumns) : -1;
  const margin = gapWidth(-1);
  const columnLeft: number[] = [];
  let x = margin;
  for (let column = 0; column < columns; column += 1) {
    columnLeft.push(x);
    x += columnWidth[column]! + gapWidth(column);
  }
  const width = Math.ceil(x);
  const laneX = (entry: Lane, gap: number) => (gap < 0 ? 0 : columnLeft[gap]!) + laneAt.get(entry)!;

  // Rows: skip lanes, room above the marks for goals and conditions, words, return lanes.
  const rowLines: RowLines[] = rows.map(() => ({ chips: false, takes: false }));
  for (const step of flow.steps) {
    const said = stepWords.get(step.slug)!;
    if (said.chips.length > 0) rowLines[rowOf(step)]!.chips = true;
    if (said.takes) rowLines[rowOf(step)]!.takes = true;
  }
  /** How far each row's skip and return lanes reach from the first, each with room for the condition over it. */
  const laneReach = { skip: rows.map((): number[] => []), return: rows.map((): number[] => []) };
  for (const plan of plans) {
    if (plan.rowLane < 0) continue;
    const reach = laneReach[plan.route === 'return' ? 'return' : 'skip'][plan.laneRow]!;
    reach.push((reach.at(-1) ?? 0) + ROW_LANE + (plan.label?.seat === 'lane' ? plan.label.height + 2 * LABEL_AIR : 0));
  }
  const lanesHeight = (reach: readonly number[]) => (reach.length > 0 ? 8 + reach.at(-1)! : 0);
  // A caption over the steps whose order is not stated takes a band above every row.
  let rowTop = firstUnordered >= 0 ? CAPTION_ROOM : 0;
  const rowPlaces: FlowRowPlace[] = rows.map((row, index) => {
    const skip = lanesHeight(laneReach.skip[index]!);
    let above: number = FLOW.above;
    let below: number = FAN_REACH + 4;
    for (const step of flow.steps) {
      if (rowOf(step) !== index) continue;
      const said = stepWords.get(step.slug)!;
      above = Math.max(above, goalsAbove(said) + 8, FAN_REACH + 12);
      below = Math.max(below, wordsBelow(rowLines[index]!, said));
    }
    for (const { label, index: arrow, from, to } of plans) {
      if (!label || label.seat === 'lane' || rowOf(label.seat === 'turn' ? to : from) !== index) continue;
      const dy = label.seat === 'turn' ? entryDy.get(arrow)! : exitDy.get(arrow)!;
      const reach = label.seat === 'turn' ? label.height / 2 : LABEL_AIR + label.height;
      if (label.seat !== 'under') above = Math.max(above, reach + 6 - dy);
      if (label.seat !== 'over') below = Math.max(below, reach + 6 + dy);
    }
    const returns = lanesHeight(laneReach.return[index]!);
    const needed = skip + above + below + returns + FLOW.below;
    const height = Math.max(FLOW.rowMin, Math.ceil(needed));
    const lift = Math.round((height - needed) * 0.4);
    const place = { slug: row?.slug ?? null, title: row?.title ?? null, top: rowTop, height, markY: rowTop + skip + above + lift };
    rowTop += height;
    return place;
  });
  const skipLaneY = (row: number, order: number) => rowPlaces[row]!.top + 8 + laneReach.skip[row]![order]! - ROW_LANE / 2;
  const returnLaneY = (row: number, order: number) => rowPlaces[row]!.top + rowPlaces[row]!.height - FLOW.below - 8 - (laneReach.return[row]![order - 1] ?? 0) - ROW_LANE / 2;

  // Steps, their words and their gates: one pass.
  const settledSteps: SettledStep[] = flow.steps.map((step, index) => {
    const row = rowOf(step);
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
    const gates: GatePlace[] = [];
    if (said.gates.length > 0) top += 6;
    let leadStart: Point = { x: left + FLOW.radius + CLEAR, y: markY };
    said.gates.forEach((gate, order) => {
      const gx = left + 2 * FLOW.radius + (order + 1) * FLOW.gateLead + (2 * order + 1) * FLOW.gateTip;
      const placedLines: GateLine[] = gate.lines.map((line) => {
        const placedLine = { kind: line.kind, text: line.text, bases: line.bases, differ: line.differ, box: box(left, top, line.width, FLOW.lineHeight) };
        top += FLOW.lineHeight;
        return placedLine;
      });
      const end = { x: gx - FLOW.gateTip - FLOW.gap, y: markY };
      const { body, head } = withHead(sample(leadStart, [{ kind: 'line', to: end }]));
      gates.push({ step: step.slug, slug: gate.slug, title: gate.title, x: gx, y: markY, lines: placedLines, lead: { d: pathData(body), start: leadStart, end, head } });
      leadStart = { x: gx + FLOW.gateTip + FLOW.gap, y: markY };
    });
    const commitments: CommitmentPlace[] = [];
    if (said.commitments.length > 0) top += 8;
    for (const commitment of said.commitments) {
      const chip = chips.find((candidate) => candidate.slug === commitment.about);
      const tall = (commitment.lines.length + (commitment.dueLine ? 1 : 0)) * FLOW.lineHeight;
      const from = chip ? chip.box.left : left;
      commitments.push({
        slug: commitment.slug,
        title: commitment.title,
        lines: commitment.lines,
        pastDue: commitment.pastDue,
        due: commitment.due,
        box: box(from, top, commitment.width - (from - left), tall),
        tieFrom: chip ? { x: chip.box.left + 8, y: chip.box.bottom } : { x: left + 8, y: titleBox.bottom },
      });
      top += tall;
    }
    let goalBottom = markY - FLOW.radius - 10;
    const goals: GoalPlace[] = said.goals.map((goal) => {
      const tall = (goal.detail ? 2 : 1) * FLOW.labelHeight;
      const boxTop = goalBottom - tall;
      goalBottom = boxTop - 4;
      return { slug: goal.slug, title: goal.title, detail: goal.detail, verdict: goal.verdict, mark: { x: left + 6, y: boxTop + FLOW.labelHeight / 2 }, box: box(left, boxTop, goal.width, tall) };
    });
    const extent = unionBox([
      box(left, markY - FLOW.radius, 2 * FLOW.radius, 2 * FLOW.radius),
      titleBox,
      ...chips.map((chip) => chip.box),
      ...(takes ? [takes.box] : []),
      ...commitments.map((entry) => entry.box),
      ...goals.map((goal) => goal.box),
      ...gates.flatMap((gate) => [box(gate.x - FLOW.gateTip, markY - FLOW.gateTip, 2 * FLOW.gateTip, 2 * FLOW.gateTip), ...gate.lines.map((line) => line.box)]),
    ]);
    const place: StepPlace = { slug: step.slug, index, step, row, column, x: left + FLOW.radius, y: markY, hollow: step.onlyWritten, title: said.title, titleBox, chips, takes, commitments, goals, extent };
    return { place, gates };
  });
  const placeOf = new Map(settledSteps.map((entry) => [entry.place.slug, entry]));

  // Arrows: each drawn from its fixed shape, one pass.
  const at = (point: Point, column: number): Anchored => ({ x: point.x, y: point.y, at: column });
  /** An S from one height to another within one lane. */
  const sCurve = (from: Anchored, to: Anchored): AnchoredPiece => ({ kind: 'cubic', c1: { x: (from.x + to.x) / 2, y: from.y, at: from.at }, c2: { x: (from.x + to.x) / 2, y: to.y, at: from.at }, to });
  /** A turn that goes on past its lane and comes back to it at another height: a return's two bends. */
  const uTurn = (from: Anchored, to: Anchored, reach: number): AnchoredPiece => ({ kind: 'cubic', c1: { x: from.x + reach, y: from.y, at: from.at }, c2: { x: to.x + reach, y: to.y, at: from.at }, to });
  const settledArrows: SettledArrow[] = plans.map((plan) => {
    const source = placeOf.get(plan.from.slug)!;
    const target = placeOf.get(plan.to.slug)!;
    const lastGate = source.gates[source.gates.length - 1];
    const sourceMark: MarkPlace = lastGate
      ? { id: `${plan.from.slug}#gate`, kind: 'gate', x: lastGate.x, y: lastGate.y }
      : { id: plan.from.slug, kind: 'step', x: source.place.x, y: source.place.y };
    const targetMark: MarkPlace = { id: plan.to.slug, kind: 'step', x: target.place.x, y: target.place.y };
    const fromColumn = source.place.column;
    const toColumn = target.place.column;
    const start = at(sidePort(sourceMark, 1, exitDy.get(plan.index) ?? 0), fromColumn);
    const end = at(sidePort(targetMark, -1, entryDy.get(plan.index) ?? 0), toColumn);
    const pieces: AnchoredPiece[] = [];
    if (plan.route === 'straight') {
      if (Math.abs(start.y - end.y) < 0.01) pieces.push({ kind: 'line', to: end });
      else pieces.push(sCurve(start, end));
    } else {
      const out = laneX(plan.out!, fromColumn);
      const outStart = at({ x: out - SPAN, y: start.y }, fromColumn);
      pieces.push({ kind: 'line', to: outStart });
      if (plan.route === 'curve' && !plan.into) {
        const turned = at({ x: out + SPAN, y: end.y }, fromColumn);
        pieces.push(sCurve(outStart, turned), { kind: 'line', to: end });
      } else {
        const into = laneX(plan.into!, toColumn - 1);
        const laneY = plan.route === 'return' ? returnLaneY(plan.laneRow, plan.rowLane) : skipLaneY(plan.laneRow, plan.rowLane);
        if (plan.route === 'return') {
          pieces.push(uTurn(outStart, at({ x: out - SPAN, y: laneY }, fromColumn), 2 * SPAN));
          pieces.push({ kind: 'line', to: at({ x: into + SPAN, y: laneY }, toColumn - 1) });
          pieces.push(uTurn(at({ x: into + SPAN, y: laneY }, toColumn - 1), at({ x: into + SPAN, y: end.y }, toColumn - 1), -2 * SPAN));
        } else {
          pieces.push(sCurve(outStart, at({ x: out + SPAN, y: laneY }, fromColumn)));
          pieces.push({ kind: 'line', to: at({ x: into - SPAN, y: laneY }, toColumn - 1) });
          pieces.push(sCurve(at({ x: into - SPAN, y: laneY }, toColumn - 1), at({ x: into + SPAN, y: end.y }, toColumn - 1)));
        }
        pieces.push({ kind: 'line', to: end });
      }
    }
    return { index: plan.index, arrow: plan.arrow, route: plan.route, start, pieces, label: null };
  });

  plans.forEach((plan, order) => {
    const label = plan.label;
    if (!label) return;
    const settled = settledArrows[order]!;
    const column = label.seat === 'lane' ? runColumn(plan) : columnOf(plan.from);
    const end = settled.pieces[settled.pieces.length - 1]!.to;
    const runY = label.seat === 'lane' ? settled.pieces[1]!.to.y : settled.start.y;
    const top = label.seat === 'turn' ? end.y - label.height / 2 : label.seat === 'under' ? runY + LABEL_AIR : runY - LABEL_AIR - label.height;
    settled.label = { text: label.text, lines: label.lines, basis: label.basis, box: box(columnLeft[column]! + label.left, top, label.width, label.height), at: column };
  });

  checkClearance(settledSteps, settledArrows, columnLeft, rowPlaces, work);
  const unordered = firstUnordered >= 0
    ? { text: words.orderNotStated, box: box(columnLeft[firstUnordered]!, 4, measure(words.orderNotStated, 'label'), FLOW.labelHeight), at: firstUnordered }
    : null;
  return { columns, width: Math.max(width, Math.ceil((unordered?.box.right ?? 0) + FLOW.edge)), height: rowTop, rows: rowPlaces, steps: settledSteps, arrows: settledArrows, work, unordered };
}

/**
 * Tests each arrow's pieces against what stands where it passes: a level line against the marks
 * and words of its own row in the columns it spans, a curve at `CURVE_CHECKS` points against the
 * column on either side of the gap it bends in. Every other arrow's condition counts as a word.
 */
function checkClearance(steps: readonly SettledStep[], arrows: readonly SettledArrow[], columnLeft: readonly number[], rows: readonly FlowRowPlace[], work: SettleWork): void {
  type Standing = { owner: string; box: Box } | { owner: string; mark: MarkPlace };
  const byColumn = new Map<number, Standing[]>();
  const put = (column: number, entry: Standing) => byColumn.set(column, [...(byColumn.get(column) ?? []), entry]);
  for (const { place, gates } of steps) {
    const column = place.column;
    put(column, { owner: place.slug, mark: { id: place.slug, kind: 'step', x: place.x, y: place.y } });
    for (const area of [place.titleBox, ...place.chips.map((chip) => chip.box), ...(place.takes ? [place.takes.box] : []), ...place.commitments.map((entry) => entry.box), ...place.goals.map((goal) => goal.box)]) put(column, { owner: place.slug, box: area });
    for (const gate of gates) {
      put(column, { owner: place.slug, mark: { id: `${place.slug}#gate`, kind: 'gate', x: gate.x, y: gate.y } });
      for (const line of gate.lines) put(column, { owner: place.slug, box: line.box });
    }
  }
  for (const arrow of arrows) if (arrow.label) put(arrow.label.at, { owner: `arrow:${arrow.index}`, box: arrow.label.box });
  /** The column whose left edge is nearest left of `x`: a gap counts with the column on its left. */
  const columnAt = (x: number) => {
    let low = 0;
    let high = columnLeft.length - 1;
    if (x < (columnLeft[0] ?? 0)) return -1;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      if (columnLeft[mid]! <= x) low = mid;
      else high = mid - 1;
    }
    return low;
  };
  const rowAt = (y: number) => rows.findIndex((row) => y >= row.top && y < row.top + row.height);
  for (const arrow of arrows) {
    const ends = new Set([arrow.arrow.from, arrow.arrow.to]);
    const near = (point: Point, entry: Standing) => {
      work.checks += 1;
      if (entry.owner === `arrow:${arrow.index}`) return false;
      // The marks it leaves and enters are its own ends: it starts and stops at their gap.
      if ('mark' in entry) return !ends.has(entry.owner) && distanceToMark(point, entry.mark) < FLOW.gap - 0.5;
      return distanceToBox(point, entry.box) < FLOW.clear;
    };
    let from: Point = arrow.start;
    for (const piece of arrow.pieces) {
      const points: Point[] = piece.kind === 'cubic'
        ? Array.from({ length: CURVE_CHECKS }, (_, step) => cubicAt(from, piece.c1, piece.c2, piece.to, (step + 1) / (CURVE_CHECKS + 1)))
        : [];
      if (piece.kind === 'line') {
        // A level line: walk the columns it spans, testing the boxes of its row at its height.
        const row = rowAt(from.y);
        const low = Math.min(from.x, piece.to.x);
        const high = Math.max(from.x, piece.to.x);
        for (let column = columnAt(low); column <= columnAt(high); column += 1) {
          for (const entry of byColumn.get(column) ?? []) {
            const area = 'box' in entry ? entry.box : { left: entry.mark.x - FLOW.radius, right: entry.mark.x + FLOW.radius, top: entry.mark.y - FLOW.radius, bottom: entry.mark.y + FLOW.radius };
            if (row >= 0 && (area.bottom < rows[row]!.top || area.top > rows[row]!.top + rows[row]!.height)) continue;
            const x = Math.max(low, Math.min(high, (area.left + area.right) / 2));
            if (near({ x, y: from.y }, entry)) work.blocked += 1;
          }
        }
      }
      for (const point of points) {
        const column = columnAt(point.x);
        for (const entry of [...(byColumn.get(column) ?? []), ...(byColumn.get(column + 1) ?? [])]) if (near(point, entry)) work.blocked += 1;
      }
      from = piece.to;
    }
  }
}

/**
 * The settled flow spread over `room`: each gap between two columns gains the same width, up to
 * `FLOW.spread`, and everything moves with its column. Arithmetic only: nothing is measured or
 * searched, so a resize costs one pass over the places.
 */
export function spreadFlow(settled: SettledFlow, room: number): FlowGeometry {
  const extra = settled.columns > 1 && room > settled.width ? Math.min(FLOW.spread, (room - settled.width) / (settled.columns - 1)) : 0;
  const shift = (column: number) => Math.max(0, column) * extra;
  const moved = (point: Anchored): Point => ({ x: point.x + shift(point.at), y: point.y });
  const movedBox = (area: Box, column: number): Box => ({ left: area.left + shift(column), top: area.top, right: area.right + shift(column), bottom: area.bottom });
  const movedPoint = (point: Point, column: number): Point => ({ x: point.x + shift(column), y: point.y });

  const steps: StepPlace[] = [];
  const gates: GatePlace[] = [];
  const marks: MarkPlace[] = [];
  const words: Array<{ owner: string; box: Box }> = [];
  for (const { place, gates: own } of settled.steps) {
    const column = place.column;
    const step: StepPlace = {
      ...place,
      x: place.x + shift(column),
      titleBox: movedBox(place.titleBox, column),
      chips: place.chips.map((chip) => ({ ...chip, box: movedBox(chip.box, column) })),
      takes: place.takes ? { ...place.takes, box: movedBox(place.takes.box, column) } : null,
      commitments: place.commitments.map((entry) => ({ ...entry, box: movedBox(entry.box, column), tieFrom: movedPoint(entry.tieFrom, column) })),
      goals: place.goals.map((goal) => ({ ...goal, box: movedBox(goal.box, column), mark: movedPoint(goal.mark, column) })),
      extent: movedBox(place.extent, column),
    };
    steps.push(step);
    marks.push({ id: step.slug, kind: 'step', x: step.x, y: step.y });
    words.push({ owner: step.slug, box: step.titleBox });
    for (const chip of step.chips) words.push({ owner: step.slug, box: chip.box });
    if (step.takes) words.push({ owner: step.slug, box: step.takes.box });
    for (const entry of step.commitments) words.push({ owner: step.slug, box: entry.box });
    for (const goal of step.goals) words.push({ owner: step.slug, box: goal.box });
    own.forEach((gate, order) => {
      const start = movedPoint(gate.lead.start, column);
      const end = movedPoint(gate.lead.end, column);
      const head = gate.lead.head.map((point) => movedPoint(point, column)) as [Point, Point, Point];
      const lead = { d: pathData([start, { x: end.x - FLOW.headLength, y: end.y }]), start, end, head };
      const lines = gate.lines.map((line) => ({ ...line, box: movedBox(line.box, column) }));
      gates.push({ ...gate, x: gate.x + shift(column), lines, lead });
      marks.push({ id: `${step.slug}#gate${order === 0 ? '' : order}`, kind: 'gate', x: gate.x + shift(column), y: gate.y });
      for (const line of lines) words.push({ owner: step.slug, box: line.box });
    });
  }
  const arrows: ArrowPlace[] = settled.arrows.map((arrow) => {
    const start = moved(arrow.start);
    const pieces: Piece[] = arrow.pieces.map((piece) => (piece.kind === 'line' ? { kind: 'line', to: moved(piece.to) } : { kind: 'cubic', c1: moved(piece.c1), c2: moved(piece.c2), to: moved(piece.to) }));
    const points = sample(start, pieces);
    const { body, head } = withHead(points);
    const end = points[points.length - 1]!;
    const label = arrow.label
      ? (() => {
        const area = movedBox(arrow.label.box, arrow.label.at);
        return { text: arrow.label.text, lines: arrow.label.lines, basis: arrow.label.basis, x: (area.left + area.right) / 2, y: (area.top + area.bottom) / 2, box: area };
      })()
      : null;
    return { index: arrow.index, arrow: arrow.arrow, from: arrow.arrow.from, to: arrow.arrow.to, route: arrow.route, d: pathData(body), points, start, end, head, length: pathLength(points), label, pieces };
  });
  const unordered = settled.unordered ? { text: settled.unordered.text, box: movedBox(settled.unordered.box, settled.unordered.at) } : null;
  if (unordered) words.push({ owner: 'unordered', box: unordered.box });
  return { width: Math.ceil(settled.width + extra * Math.max(0, settled.columns - 1)), height: settled.height, rows: settled.rows, steps, arrows, gates, marks, words, unordered };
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
