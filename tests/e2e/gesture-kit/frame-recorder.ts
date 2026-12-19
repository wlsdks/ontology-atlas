import type { Page } from "@playwright/test";

import type { MapPose, PoseReader } from "./map-pose";

/** What reached the page between two frames. */
export interface FrameInput {
  /** Signed pointer travel while pressed, CSS pixels. */
  x: number;
  y: number;
  /** Distance travelled on each axis, whatever the direction. */
  travelX: number;
  travelY: number;
  /** Signed wheel pixels. */
  wheel: number;
  /** Was the button down at any moment of this frame, and is it down at its end? */
  touched: boolean;
  held: boolean;
  /** Pointer position at the end of the frame. */
  pointerX: number;
  pointerY: number;
}

export interface GestureFrame {
  /** Page clock when the frame was read. */
  atMs: number;
  pose: MapPose;
  input: FrameInput;
}

interface RecorderWindow {
  __gestureRecorder?: { read: () => Omit<GestureFrame, "pose">; wheels: () => number };
}

/**
 * Counts the input the window itself received, so a lost or merged event shows. Runs inside the
 * page, or in a unit test's window, so it may name nothing outside its own body.
 */
export function recordInputHere(): void {
  const host = window as unknown as RecorderWindow;
  const fresh = () => ({ x: 0, y: 0, travelX: 0, travelY: 0, wheel: 0 });
  let since = fresh();
  let held = false;
  let touched = false;
  let wheels = 0;
  let pointer = { x: 0, y: 0 };
  const onPointer = (event: PointerEvent) => {
    if (held) {
      const dx = event.clientX - pointer.x;
      const dy = event.clientY - pointer.y;
      since.x += dx;
      since.y += dy;
      since.travelX += Math.abs(dx);
      since.travelY += Math.abs(dy);
    }
    pointer = { x: event.clientX, y: event.clientY };
    held = event.type === "pointercancel" ? false : event.buttons !== 0;
    touched ||= held || event.type === "pointerup";
  };
  const onWheel = (event: WheelEvent) => {
    since.wheel += event.deltaY;
    wheels += 1;
  };
  const pointerEvents = ["pointerdown", "pointermove", "pointerup", "pointercancel"] as const;
  for (const type of pointerEvents) window.addEventListener(type, onPointer, true);
  window.addEventListener("wheel", onWheel, { capture: true, passive: true });
  host.__gestureRecorder = {
    wheels: () => wheels,
    read: () => {
      const frame = { atMs: performance.now(), input: { ...since, touched, held, pointerX: pointer.x, pointerY: pointer.y } };
      since = fresh();
      touched = held;
      return frame;
    },
  };
}

export const installFrameRecorder = (page: Page): Promise<void> => page.evaluate(recordInputHere);

/** What `recordInputHere` counted since the last read. */
export const readInputHere = (): Omit<GestureFrame, "pose"> => (window as unknown as RecorderWindow).__gestureRecorder!.read();

/** The pose now, and the input since the last read, in one trip to the page. */
export async function readFrame(page: Page, readPose: PoseReader): Promise<GestureFrame> {
  const frame = await page.evaluate<Omit<GestureFrame, "pose"> & { pose: GestureFrame["pose"] | null }>(
    `({ pose: (${readPose.toString()})(), ...window.__gestureRecorder.read() })`,
  );
  if (!frame.pose) throw new Error("The map publishes no pose: is the page open with ?e2e=1 and the map drawn?");
  return { ...frame, pose: frame.pose };
}

export function countWheels(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as RecorderWindow).__gestureRecorder!.wheels());
}

/** Chromium answers a wheel command before the page handles it; a pointer command only after. */
export async function waitForWheel(page: Page, count: number): Promise<void> {
  await page.waitForFunction(
    (wanted) => (window as unknown as RecorderWindow).__gestureRecorder!.wheels() >= wanted,
    count,
    { polling: "raf" },
  );
}
