/** What must hold on every frame while the hand holds a concept of the map. Pure, like `frame-invariants.ts`. */

import { everyValueFinite, holdsStill } from "./frame-invariants";
import type { GestureRecording } from "./gesture-stage";

/** `--map-hysteresis-px`: past it a pressed concept is in the hand. */
const DRAG_STARTS_BY_PX = 7;

/** A tenth of a pixel: thinner than any stroke the map draws. */
const DRAWN_TOLERANCE_PX = 0.1;

/** Enough to see the shape of a fault that repeats on every frame after it. */
const SHOWN_FRAMES = 4;

const figure = (value: number) => Number(value.toPrecision(4)).toString();

/**
 * Once in the hand the concept stays there: every frame it is drawn, the map names it as held, and
 * it goes exactly as far as the hand did. It may start late by the press's own slack, never with a jump.
 */
export function conceptStaysInHand({ frames }: GestureRecording, id: string): string[] {
  const started = frames.findIndex((frame) => frame.input.held && frame.pose.holds === "node");
  if (started === -1) return [`the hand never held ${id}`];
  const released = frames.findIndex((frame, index) => index > started && !frame.input.held);
  const held = released === -1 ? frames.length : released;
  const problems: string[] = [];
  const told = (index: number, text: string) => problems.push(`frame ${index} (${Math.round(frames[index]!.atMs - frames[0]!.atMs)} ms): ${text}`);

  const unspent = frames.slice(0, started).reduce((sum, { input }) => ({ x: sum.x + input.x, y: sum.y + input.y }), { x: 0, y: 0 });
  if (Math.hypot(unspent.x, unspent.y) > DRAG_STARTS_BY_PX) told(started, `${id} came along only after the hand went ${figure(Math.hypot(unspent.x, unspent.y))} px`);

  for (let index = Math.max(1, started); index < held; index += 1) {
    const { pose, input } = frames[index]!;
    if (pose.holds !== "node" || pose.heldNode !== id) told(index, `the hand held ${pose.heldNode ?? pose.holds} instead of ${id}`);
    const at = pose.nodes[id];
    const was = frames[index - 1]!.pose.nodes[id];
    if (!at || !was) {
      told(index, `${id} is not drawn`);
      continue;
    }
    const step = { x: at[0] - was[0], y: at[1] - was[1] };
    const away = Math.hypot(step.x - input.x, step.y - input.y);
    // In the frame it starts, the part of the travel inside the press's slack is not the concept's.
    const allowed = index === started ? Math.hypot(input.travelX, input.travelY) : 0;
    if (away > allowed + DRAWN_TOLERANCE_PX) told(index, `${id} stepped ${figure(step.x)}, ${figure(step.y)} where the hand went ${figure(input.x)}, ${figure(input.y)}`);
  }
  return problems.slice(0, SHOWN_FRAMES);
}

/** The same concepts are on the map on every frame. */
export function sameConceptsDrawn({ frames }: GestureRecording): string[] {
  const first = new Set(Object.keys(frames[0]!.pose.nodes));
  const index = frames.findIndex(({ pose }) => {
    const now = Object.keys(pose.nodes);
    return now.length !== first.size || now.some((id) => !first.has(id));
  });
  if (index === -1) return [];
  const now = new Set(Object.keys(frames[index]!.pose.nodes));
  const changed = [...[...now].filter((id) => !first.has(id)).map((id) => `+${id}`), ...[...first].filter((id) => !now.has(id)).map((id) => `-${id}`)];
  return [`frame ${index}: the concepts drawn changed: ${changed.slice(0, SHOWN_FRAMES).join(", ")}`];
}

/** Every rule of holding a concept: it stays in the hand, and the map under it stands. */
export function conceptDragProblems(drag: GestureRecording, id: string): string[] {
  return [...everyValueFinite(drag), ...conceptStaysInHand(drag, id), ...holdsStill(drag, ["x", "y", "scale"]), ...sameConceptsDrawn(drag)];
}
