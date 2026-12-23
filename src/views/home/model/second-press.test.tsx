import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DOUBLE_TAP_WINDOW_MS } from "@/widgets/ontology-map";
import { expectSecondPress, letsSecondPressThrough } from "./second-press";

const pointer = (type: string, x: number) =>
  window.dispatchEvent(Object.assign(new Event(type), { clientX: x, clientY: 500 }));
const press = (init: { button?: number } = {}) => expectSecondPress({ clientX: 1400, clientY: 500, button: 0, ctrlKey: false, ...init });

let box: HTMLElement;
let leave: (() => void) | undefined;
const passes = () => box.hasAttribute("data-second-press");

beforeEach(() => {
  vi.useFakeTimers();
  box = document.createElement("div");
  leave = letsSecondPressThrough(box);
});
afterEach(() => {
  pointer("pointercancel", 0);
  leave?.();
  vi.useRealTimers();
});

describe("the second press of a double click on the map", () => {
  it("passes through a panel the first press opened, until the double-click window ends", () => {
    press();
    pointer("pointerup", 1400);
    pointer("pointermove", 1404);
    vi.advanceTimersByTime(DOUBLE_TAP_WINDOW_MS - 1);
    expect(passes()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(passes()).toBe(false);
  });

  it("gives the panel back at once when the pointer goes elsewhere", () => {
    press();
    pointer("pointerup", 1400);
    pointer("pointermove", 1420);
    expect(passes()).toBe(false);
  });

  it("is not expected after a press for the menu", () => {
    press({ button: 2 });
    expect(passes()).toBe(false);
  });
});
