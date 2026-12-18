import type { CDPSession, Page } from "@playwright/test";

import type { GestureEvent } from "./gesture-trace";

const CDP_TYPE = { move: "mouseMoved", press: "mousePressed", release: "mouseReleased", wheel: "mouseWheel" } as const;

/** The Shift bit of CDP's `modifiers`; a key held through `page.keyboard` does not reach these events. */
const CDP_SHIFT = 8;

export interface GestureInput {
  /** Sends one event; resolves once the page has handled it. `timestampMs` is epoch time. */
  send: (event: GestureEvent, timestampMs?: number) => Promise<void>;
}

/** The browser's own input path (CDP `Input.dispatchMouseEvent`), which carries a timestamp `page.mouse` cannot. */
export async function openGestureInput(page: Page): Promise<GestureInput> {
  const session: CDPSession = await page.context().newCDPSession(page);
  // Chromium divides a replayed wheel's pixels by the device pixel ratio before the page reads them.
  const wheelPixelRatio = await page.evaluate(() => window.devicePixelRatio);
  let held = false;
  return {
    send: async (event, timestampMs) => {
      if (event.kind === "press") held = true;
      if (event.kind === "release") held = false;
      const pressesLeft = event.kind === "press" || event.kind === "release";
      await session.send("Input.dispatchMouseEvent", {
        type: CDP_TYPE[event.kind],
        x: event.x,
        y: event.y,
        button: held || pressesLeft ? "left" : "none",
        buttons: held ? 1 : 0,
        clickCount: pressesLeft ? 1 : 0,
        pointerType: "mouse",
        modifiers: event.shift ? CDP_SHIFT : 0,
        ...(event.kind === "wheel" ? { deltaX: 0, deltaY: (event.wheelY ?? 0) * wheelPixelRatio } : {}),
        ...(timestampMs === undefined ? {} : { timestamp: timestampMs / 1000 }),
      });
    },
  };
}
