import type { ArcPath } from "../../../../flat-graph/marks";
import { arcCrossesBox } from "../../../../flat-graph/names/lit-lines";
import { inside, overlaps, type LensDisc } from "../rank-tag";
import { bowInto, bowsByFault, bowFaults, chooseBow, type Bow, type LaidLine } from "./bow";
import { boxAt, headOf, type LineScene, type SceneName } from "./line-scene";
import { BOW_FAULT, BOW_FAULT_TO_MEND } from "./line-values";
import { groundFaults, seatBox, seatNames, type EndName, type NameSides } from "./name-seats";
import { numberOnLine, visiblePart } from "./number-place";

/** A line from disc to disc looking for its bow. */
export interface BowedLine {
  from: LensDisc;
  to: LensDisc;
  path: ArcPath;
  /** The bow it holds, null for a line that has yet to choose one. */
  held: Bow | null;
  hasNumber: boolean;
}

/** By how much each says less than it should; an arrowhead under another line still shows, but as a barb on it. */
const HIDDEN_HEAD = 4;
const NUMBER_WITHOUT_ROOM = 2;
const CROSSED_HEAD = 1;
const MOST_ROUNDS = 2;

/** The names the lines stand among, each end's on its side. */
export function namesSeated(fixed: readonly SceneName[], ends: readonly EndName[], sides: NameSides): SceneName[] {
  return [...fixed, ...ends.map((end) => ({ id: end.id, isLit: true, box: seatBox(end, sides.get(end.id) ?? end.drawn) }))];
}

/** How much of what the lines say is hidden: arrowheads under a kept name, another arrowhead or a line, and numbers with no room on their line. */
function hidden(lines: readonly BowedLine[], scene: LineScene): number {
  const heads = lines.map(({ path }) => headOf(path));
  const kept = scene.names.filter((name) => name.isLit || name.isTitle === true);
  return lines.reduce((sum, { path, hasNumber }, k) => {
    // A bow out of the free map gains nothing on one with no room for its number.
    if (visiblePart(path, scene.free) === null) return sum + (hasNumber ? NUMBER_WITHOUT_ROOM : 0);
    const isInView = inside(boxAt(path.b, 0), scene.free);
    const isHidden = isInView && (kept.some(({ box }) => overlaps(box, heads[k]!)) || heads.some((head, j) => j !== k && overlaps(head, heads[k]!)));
    const isCrossed = isInView && lines.some((other, j) => j !== k && arcCrossesBox(other.path, heads[k]!));
    const others = { numbers: [], heads, lines: [] };
    return sum + (isHidden ? HIDDEN_HEAD : isCrossed ? CROSSED_HEAD : 0) + (hasNumber && !numberOnLine(path, null, scene, others) ? NUMBER_WITHOUT_ROOM : 0);
  }, 0);
}

/**
 * Chooses every line's bow and every end name's side together: the bows first, one by one, then the
 * names off the arrowheads, then, while an arrowhead stays hidden or a held bow has come to run badly,
 * another bow for one line at a time. A line that holds its bow keeps its side and may only change its
 * rise. O(lines² × bows × (names + discs)).
 */
export function arrangeLines(lines: readonly BowedLine[], ends: readonly EndName[], scene: LineScene, held: NameSides): { bows: Bow[]; sides: NameSides } {
  const amongNames = { ...scene, names: namesSeated(scene.names, ends, held) };
  const bows: (Bow | null)[] = lines.map((line) => line.held);
  const layOut = (k: number, bow: Bow) => {
    const { from, to, path } = lines[k]!;
    bows[k] = bow;
    bowInto(path, from, to, bow);
  };
  const others = (k: number): LaidLine[] => lines.flatMap(({ from, to, path }, j) => (j === k || !bows[j] ? [] : [{ from: from.id, to: to.id, bow: bows[j]!, path }]));
  lines.forEach((line, k) => { if (line.held) layOut(k, line.held); });
  lines.forEach((line, k) => { if (!line.held) layOut(k, chooseBow(line.path, line.from, line.to, amongNames, others(k))); });

  const ground = groundFaults(ends, scene);
  const seated = () => {
    const sides = seatNames(ends, ground, lines.map(({ path }) => path), held);
    return { sides, scene: { ...scene, names: namesSeated(scene.names, ends, sides) } };
  };
  let best = seated();
  let least = hidden(lines, best.scene);
  for (let round = 0; round < MOST_ROUNDS; round += 1) {
    const before = least;
    for (let k = 0; k < lines.length; k += 1) {
      const { path, from, to, held: own } = lines[k]!;
      const now = bows[k]!;
      const faultsNow = own ? bowFaults(path, now, from.id, to.id, best.scene, others(k)) : 0;
      if (least === 0 && faultsNow < BOW_FAULT_TO_MEND) continue;
      let kept = now;
      for (const { bow, faults } of bowsByFault(path, from, to, best.scene, others(k))) {
        if ((bow.side === now.side && bow.steps === now.steps) || (own && bow.side !== own.side) || faults >= BOW_FAULT.sameAsOpposite) continue;
        layOut(k, bow);
        const tried = seated();
        const left = hidden(lines, tried.scene);
        if (left < least || (left === least && faultsNow >= BOW_FAULT_TO_MEND && faults < faultsNow && kept === now)) [kept, best, least] = [bow, tried, left];
      }
      layOut(k, kept);
    }
    if (least === 0 || least === before) break;
  }
  return { bows: bows as Bow[], sides: best.sides };
}
