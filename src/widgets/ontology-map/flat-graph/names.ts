import { isProject } from "../dial/dial-model";
import type { Box } from "../dial/dial-shapes";
import type { FlatGraphLayout, FlatGraphPaintTokens } from "./flat-graph-shapes";
import { admit } from "./names/admit";
import { keepsRestSides } from "./names/sides";
import { stepScale, zoomStep } from "./names/zoom-step";
import type { NameAdmission, NameInput, PlacedName } from "./names/placed-name";

/** Whether a screen box overlaps any of `obstacles`. O(obstacles). */
export function boxUnderAny(obstacles: readonly Box[], minX: number, maxX: number, minY: number, maxY: number): boolean {
  for (let i = 0; i < obstacles.length; i += 1) {
    const o = obstacles[i]!;
    if (minX < o.maxX && maxX > o.minX && minY < o.maxY && maxY > o.minY) return true;
  }
  return false;
}

/** The end of the run of names from `from` that one concept placed together: a name with its caption or reach line. */
export function nameBlockEnd(names: readonly PlacedName[], from: number): number {
  let end = from + 1;
  while (end < names.length && names[end]!.id === names[from]!.id) end += 1;
  return end;
}

/**
 * Whether the block `names[from, to)`, drawn about its concept's screen point (x, y), stays clear
 * of every chrome box; one line under chrome hides the block, since a caption alone names nothing.
 * Admission runs per zoom step in world space, so the chrome, which moves with the screen, is
 * judged at draw time. O(block × obstacles).
 */
export function nameBlockClear(names: readonly PlacedName[], from: number, to: number, x: number, y: number, obstacles: readonly Box[]): boolean {
  for (let i = from; i < to; i += 1) {
    const b = names[i]!.box;
    if (boxUnderAny(obstacles, x + b.minX, x + b.maxX, y + b.minY, y + b.maxY)) return false;
  }
  return true;
}

/** Whether a block draws: the selection's own name always does, since the camera framed it and it is what the reader chose. */
export function nameBlockDraws(names: readonly PlacedName[], from: number, to: number, x: number, y: number, obstacles: readonly Box[], selectedId: string | null): boolean {
  return names[from]!.id === selectedId || nameBlockClear(names, from, to, x, y, obstacles);
}

/** The steps admitted at one element-name visibility. */
interface NameSteps {
  rest: Map<number, NameAdmission>;
  /** Per attention (what is lit, the agent's focus, the open star), its admitted steps, each with its last `ANSWERS_PER_STEP` answers, the latest first. */
  focus: Map<string, Map<number, LitAnswer[]>>;
}
/** A step's answer under attention, and the sides its names were asked to keep, null where none was shown before it. */
interface LitAnswer { made: NameAdmission; from: ReadonlyMap<string, number> | null }
/**
 * Admissions for one layout, held per element-name visibility, which flips with the live scale; one
 * shared cache would drop at every crossing. Only the threshold's step is held twice; `focus` keeps at
 * most `FOCUS_CACHE_MAX` steps per visibility, each with at most `ANSWERS_PER_STEP` answers.
 */
interface NameCache {
  font: string;
  floor: number;
  stale: ReadonlyMap<string, number> | null;
  hubCaption: string | null;
  tails: ReadonlyMap<string, number> | null;
  heldSides: NameInput["heldSides"];
  withoutElements: NameSteps;
  withElements: NameSteps;
  /** What each of the last `SHOWN_KEPT` attentions was last answered, at either visibility: where its names stand now. */
  shown: Map<string, NameAdmission>;
}
export const FOCUS_CACHE_MAX = 32;
/**
 * A step met zooming in and met zooming out follows names that may stand on other sides, so it has an
 * answer for each way: with one kept, the two overwrite each other and every trip is placed again.
 * With two, every concept of the frozen vault, and of one of about 600, places nothing new from the
 * fourth trip on; in one of about 3,000 some steps are still placed again.
 */
const ANSWERS_PER_STEP = 2;
/** The attention drawn and the one it follows, which a frame draws fading. */
const SHOWN_KEPT = 2;
const caches = new WeakMap<FlatGraphLayout, NameCache>();

/** Drops a layout's admitted names: a name written into the drawn map is admitted again at its own width. */
export function forgetAdmittedNames(layout: FlatGraphLayout): void {
  caches.delete(layout);
}

/**
 * Lets go of the sides lit names stood on, once none is drawn any more: the next choice is framed and
 * named as if it were the first, so the same press takes the same camera again. O(1).
 */
export function forgetStandingNames(layout: FlatGraphLayout): void {
  caches.get(layout)?.shown.clear();
}

function nearest(map: ReadonlyMap<number, NameAdmission>, step: number, below: boolean): NameAdmission | null {
  let best: NameAdmission | null = null;
  for (const [s, a] of map) {
    if (below ? s < step && (!best || s > best.step) : s > step && (!best || s < best.step)) best = a;
  }
  return best;
}

const NO_NAMES: ReadonlySet<string> = new Set();
const NOTHING_ASKED: readonly string[] = [];

/** The disc a selected capability, element or orphan draws at, never smaller than its own. */
export function selectedDiscRadius(base: number, tokens: Pick<FlatGraphPaintTokens, "selectedDiscPx">, growth: number): number {
  return Math.max(base, tokens.selectedDiscPx * growth);
}

function withSelectedRadius(input: NameInput): NameInput {
  const focus = input.focusId;
  if (!input.selected || focus === null || input.model.domainById.has(focus) || isProject(input.model, focus)) return input;
  const own = input.discRadius;
  return { ...input, discRadius: (id) => (id === focus ? selectedDiscRadius(own(id), input.tokens, input.growth) : own(id)) };
}

/**
 * Steps over the overview where a folder of several projects is admitted first: 8 times its scale,
 * past every step in which a name was found to go and come back.
 */
const CLOSEST_STEPS = 12;

/**
 * A step of several projects at rest, admitted after every closer one up to `closest`, and naming only
 * what those name: a name keeps its size as the map grows, so it draws in towards its mark and may run
 * onto one beside it a step later, and a name that went then would come back. So zooming in only adds
 * names. Each keeps the side it has at the closer step while that is clear. O(steps not held × one admission).
 */
function admitOutwards(input: NameInput, sizesAt: NonNullable<NameInput["sizesAt"]>, step: number, closest: number, rest: Map<number, NameAdmission>): NameAdmission {
  let above = nearest(rest, closest, false);
  for (let k = closest; k >= step; k -= 1) {
    let made = rest.get(k);
    if (!made) {
      // The overview's step may centre below the overview, where no mark is ever drawn that small.
      const scale = Math.max(input.zoomFloorScale ?? 0, stepScale(k, input.tokens.zoomStepsPerOctave));
      made = admit({ ...input, ...sizesAt(scale), scale }, k, null, above?.ids ?? null, above, above);
      rest.set(k, made);
    }
    above = made;
  }
  return above!;
}

/**
 * One admission at the input's zoom, outside the per-step cache: a camera weighing a zoom it has not
 * shown yet. A name that already stands on the map keeps its side there, as it does while the camera zooms.
 */
export function admitNamesAt(input: NameInput): NameAdmission {
  const shown = caches.get(input.layout)?.shown.get(attentionOf(input)) ?? null;
  return admit(withSelectedRadius(input), zoomStep(input.scale, input.tokens.zoomStepsPerOctave), null, null, shown);
}

/**
 * Has the names of what the input lights start on the sides `landing` gives them, unless they stand
 * on the map already. The camera frames a selection by its names where it lands; placed anew where it
 * leaves and kept on the way, they would land on other sides, one of them under a panel.
 */
export function startNamesFrom(input: NameInput, landing: NameAdmission): void {
  const shown = caches.get(input.layout)?.shown;
  const attention = attentionOf(input);
  if (shown && !shown.has(attention)) keepShown(shown, attention, landing);
}

/** What the input lights and opens, by which its admissions are kept. */
const attentionOf = (input: NameInput) => `${input.attentionKey}|${input.openStarId ?? ""}|${(input.asked ?? NOTHING_ASKED).join("\n")}`;

/** Notes where an attention's names stand now, the last `SHOWN_KEPT` attentions held. O(1). */
function keepShown(shown: NameCache["shown"], attention: string, made: NameAdmission): void {
  shown.delete(attention);
  shown.set(attention, made);
  if (shown.size > SHOWN_KEPT) shown.delete(shown.keys().next().value!);
}

/** Whether no concept both hold stands on another side in one than in the other. O(sides). */
function sameSides(a: ReadonlyMap<string, number>, b: ReadonlyMap<string, number>): boolean {
  for (const [id, side] of a) if ((b.get(id) ?? side) !== side) return false;
  return true;
}

/**
 * The answer held for a step whose names stand where those now shown do, else the one made from these
 * same sides, which had to move some: any other would swing a name to where another zoom had left it.
 * Null when the step has to be made again. O(answers × sides).
 */
function answerFor(answers: readonly LitAnswer[], shown: NameAdmission | null): NameAdmission | null {
  if (shown === null) return answers[0]?.made ?? null;
  for (const { made } of answers) if (made === shown) return made;
  for (const { made } of answers) if (sameSides(made.sides, shown.sides)) return made;
  for (const { made, from } of answers) if (from !== null && sameSides(from, shown.sides)) return made;
  return null;
}

/** The step held under `attention`, or `make`'s; at most `FOCUS_CACHE_MAX` steps are kept. */
function admittedUnder(focus: NameSteps["focus"], attention: string, step: number, shown: NameAdmission | null, make: () => NameAdmission): NameAdmission {
  let steps = focus.get(attention);
  let answers = steps?.get(step);
  const held = answers && answerFor(answers, shown);
  if (held) return held;
  let admitted = 0;
  for (const kept of focus.values()) admitted += kept.size;
  if (!answers && admitted >= FOCUS_CACHE_MAX) {
    focus.clear();
    steps = undefined;
  }
  if (!steps) focus.set(attention, (steps = new Map()));
  if (!answers) steps.set(step, (answers = []));
  const made = make();
  answers.unshift({ made, from: shown?.sides ?? null });
  if (answers.length > ANSWERS_PER_STEP) answers.pop();
  return made;
}

/**
 * Names admitted at the camera's quantised zoom step, cached per step so pan and drag never
 * re-run admission. Without attention, a step's names include every name of the nearest admitted
 * step below that still has a side clear of other names, and only names the nearest admitted step
 * above also holds, so zooming in adds names and drops one only where another name takes its place;
 * of several projects it drops none (`admitOutwards`).
 */
export function admittedNames(input: NameInput): NameAdmission {
  const step = zoomStep(input.scale, input.tokens.zoomStepsPerOctave);
  const elementNames = input.elementSpacingPx >= input.tokens.elementNameSpacingPx;
  let cache = caches.get(input.layout);
  const floor = input.zoomFloorScale ?? 0;
  const tails = input.tails ?? null;
  const heldSides = input.heldSides ?? null;
  if (!cache || cache.font !== input.fontFamily || cache.floor !== floor || cache.stale !== input.staleByDomain || cache.hubCaption !== input.hubCaption || cache.tails !== tails || cache.heldSides !== heldSides) {
    cache = {
      font: input.fontFamily, floor, stale: input.staleByDomain, hubCaption: input.hubCaption, tails, heldSides,
      withoutElements: { rest: new Map(), focus: new Map() }, withElements: { rest: new Map(), focus: new Map() },
      shown: new Map(),
    };
    caches.set(input.layout, cache);
  }
  const held = elementNames ? cache.withElements : cache.withoutElements;
  const asked = input.asked ?? NOTHING_ASKED;
  if (input.lit !== null || (input.openStarId ?? null) !== null || asked.length > 0) {
    const attention = attentionOf(input);
    // Under attention a step names what the attention asks, each name on the side it stands on now
    // while it can stay, so a camera zooming across steps, or past the zoom element names begin at,
    // moves no name to another side for a better one.
    // The titles of several projects stay as they stand at rest, but for what the attention needs.
    const shown = cache.shown.get(attention) ?? null;
    const made = admittedUnder(held.focus, attention, step, shown, () => {
      const beside = shown ?? (keepsRestSides(input) ? namesAtRest(input, step, floor, held.rest) : null);
      return admit(withSelectedRadius(input), step, null, null, beside, beside ?? held.rest.get(step) ?? null);
    });
    keepShown(cache.shown, attention, made);
    return made;
  }
  const atRest = namesAtRest(input, step, floor, held.rest);
  const fresh = input.fresh ?? NOTHING_ASKED;
  if (fresh.length === 0) return atRest;
  return admittedUnder(held.focus, `fresh|${fresh.join("\n")}`, step, null, () => admit({ ...restInputOf(input), fresh }, step, atRest, null));
}

/** The input as the map rests: nothing lit, chosen or drawn between. */
function restInputOf(input: NameInput): NameInput {
  return { ...input, lit: null, focusId: null, selected: false, named: NO_NAMES, reach: null, lines: [], fresh: null };
}

function namesAtRest(input: NameInput, step: number, floor: number, rest: Map<number, NameAdmission>): NameAdmission {
  const hit = rest.get(step);
  if (hit) return hit;
  const restInput = restInputOf(input);
  const closest = zoomStep(floor > 0 ? floor : input.scale, input.tokens.zoomStepsPerOctave) + CLOSEST_STEPS;
  if (input.model.projects.length > 1 && input.sizesAt && step <= closest) return admitOutwards(restInput, input.sizesAt, step, closest, rest);
  const below = nearest(rest, step, true);
  const above = nearest(rest, step, false);
  const made = admit(restInput, step, below, above?.ids ?? null, below, below ?? above);
  rest.set(step, made);
  return made;
}
