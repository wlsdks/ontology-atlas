import type { CDPSession, Page } from "@playwright/test";

import type { GestureEvent } from "./gesture-trace";

const CDP_TYPE = { move: "mouseMoved", press: "mousePressed", release: "mouseReleased", wheel: "mouseWheel" } as const;

export interface GestureInput {
  /** Sends one event; resolves once the page has handled it. `timestampMs` is epoch time. */
  send: (event: GestureEvent, timestampMs?: number) => Promise<void>;
}

/** The browser's own input path (CDP `Input.dispatchMouseEvent`), which carries a timestamp `page.mouse` cannot. */
export async function openGestureInput(page: Page): Promise<GestureInput> {
  const session: CDPSession = await page.context().newCDPSession(page);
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
        ...(event.kind === "wheel" ? { deltaX: 0, deltaY: event.wheelY ?? 0 } : {}),
        ...(timestampMs === undefined ? {} : { timestamp: timestampMs / 1000 }),
      });
    },
  };
}
