import { act, createEvent, fireEvent } from "@testing-library/react";

import { readInputHere, recordInputHere, type GestureFrame } from "../../e2e/gesture-kit/frame-recorder";
import { FRAME_MS, recordLead, recordUntilRest, type GestureStage } from "../../e2e/gesture-kit/gesture-stage";
import type { GestureEvent } from "../../e2e/gesture-kit/gesture-trace";
import type { PoseReader } from "../../e2e/gesture-kit/map-pose";
import type { stopClock } from "./simulated-clock";

const POINTER = { move: "pointerMove", press: "pointerDown", release: "pointerUp" } as const;

/**
 * The gesture kit's stage over a map mounted in a unit test: the same traces, the same frame length
 * and the same recordings as `takeMapStage` gives a spec, so every rule of the kit reads both.
 * Events go to the canvas at their own times, a trace's first before the frame it falls in.
 */
export function takeSimulatedStage({ canvas, clock, readPose }: { canvas: HTMLCanvasElement; clock: ReturnType<typeof stopClock>; readPose: PoseReader }): Pick<GestureStage, "record"> & { play: (trace: readonly GestureEvent[], eachFrame?: () => void) => ReturnType<GestureStage["play"]> } {
  recordInputHere();
  let held = false;
  const send = (event: GestureEvent) => act(() => {
    const at = { clientX: event.x, clientY: event.y, shiftKey: event.shift === true };
    if (event.kind === "wheel") {
      const wheel = createEvent.wheel(canvas, { ...at, deltaY: event.wheelY ?? 0 });
      // jsdom stamps an event with its own running clock; a page stamps it with the one the frames run on.
      Object.defineProperty(wheel, "timeStamp", { value: clock.now() });
      fireEvent(canvas, wheel);
      return;
    }
    if (event.kind !== "move") held = event.kind === "press";
    fireEvent[POINTER[event.kind]](canvas, { ...at, pointerId: 1, pointerType: "mouse", isPrimary: true, button: 0, buttons: held ? 1 : 0 });
  });
  const draw = (ms: number) => act(() => clock.drawFrame(ms));
  const read = (): GestureFrame => {
    const pose = readPose();
    if (!pose) throw new Error("the map publishes no pose");
    return { ...readInputHere(), pose };
  };
  const nextFrame = async () => {
    draw(FRAME_MS);
    return read();
  };
  return {
    play: async (trace, eachFrame) => {
      // A press made before the trace, to select or to look for ground, is none of its input.
      readInputHere();
      const frames = await recordLead(read(), nextFrame);
      let elapsedMs = 0;
      let nextEvent = 0;
      while (nextEvent < trace.length) {
        const frameEndMs = elapsedMs + FRAME_MS;
        for (; nextEvent < trace.length && trace[nextEvent]!.atMs < frameEndMs; nextEvent += 1) {
          const event = trace[nextEvent]!;
          if (event.atMs > elapsedMs) act(() => clock.pass(event.atMs - elapsedMs));
          elapsedMs = Math.max(elapsedMs, event.atMs);
          send(event);
        }
        draw(frameEndMs - elapsedMs);
        elapsedMs = frameEndMs;
        frames.push(read());
        eachFrame?.();
      }
      return recordUntilRest(frames, nextFrame, eachFrame && (async () => eachFrame()));
    },
    record: async (act) => {
      readInputHere();
      const frames = await recordLead(read(), nextFrame);
      await act();
      frames.push(await nextFrame());
      return recordUntilRest(frames, nextFrame);
    },
  };
}
