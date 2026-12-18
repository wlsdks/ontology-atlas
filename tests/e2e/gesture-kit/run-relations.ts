/** What must hold between two or more gestures, whatever the right end pose of any one of them is. */

import type { GestureRecording } from "./gesture-stage";
import { axisChange, type MapAxis } from "./map-pose";

/** Half a pixel, and the angle that moves Neural's outer edge by half a pixel: no one sees two runs apart by less. */
const SAME_PLACE: Readonly<Record<MapAxis, number>> = { x: 0.5, y: 0.5, scale: 1e-3, yaw: 2e-3, pitch: 2e-3 };

const figure = (value: number) => Number(value.toPrecision(4)).toString();

/** How far one axis went over a whole gesture, coast included. */
export function changeOver({ frames }: GestureRecording, axis: MapAxis): number {
  return axisChange(frames[0]!.pose, frames.at(-1)!.pose, axis);
}

/** Gestures that undo each other leave the map where the first one found it. */
export function returnsToStart(runs: readonly GestureRecording[], axes: readonly MapAxis[]): string[] {
  return axes.flatMap((axis) => {
    const left = axisChange(runs[0]!.frames[0]!.pose, runs.at(-1)!.frames.at(-1)!.pose, axis);
    return Math.abs(left) > SAME_PLACE[axis] ? [`${axis} ended ${figure(left)} from where it started`] : [];
  });
}

/** One gesture cut into parts goes as far as the whole. */
export function partsReachTheWhole(whole: GestureRecording, parts: readonly GestureRecording[], axes: readonly MapAxis[]): string[] {
  return axes.flatMap((axis) => {
    const apart = parts.reduce((sum, part) => sum + changeOver(part, axis), 0) - changeOver(whole, axis);
    return Math.abs(apart) > SAME_PLACE[axis] ? [`${axis}: the parts ended ${figure(apart)} past the whole`] : [];
  });
}

/** The same path reported in more or fewer steps goes equally far. */
export function stepCountsAgree(runs: ReadonlyMap<number, GestureRecording>, axes: readonly MapAxis[]): string[] {
  return axes.flatMap((axis) => {
    const changes = [...runs].map(([steps, run]) => ({ steps, change: changeOver(run, axis) }));
    const spread = Math.max(...changes.map(({ change }) => change)) - Math.min(...changes.map(({ change }) => change));
    return spread > SAME_PLACE[axis] ? [`${axis} depends on the step count: ${changes.map(({ steps, change }) => `${steps} steps ${figure(change)}`).join(", ")}`] : [];
  });
}
