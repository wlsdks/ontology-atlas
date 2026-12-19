import { afterEach, describe, expect, it } from "vitest";
import { focusMapCanvasWhenReady, landMapCanvasFocus, MAP_CANVAS_SURFACE_ROLE } from "./focus-map-canvas";

function canvasWith(attribute: string): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.tabIndex = 0;
  canvas.setAttribute(attribute, MAP_CANVAS_SURFACE_ROLE);
  document.body.append(canvas);
  return canvas;
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("focusMapCanvasWhenReady", () => {
  it.each(["data-surface-role", "data-role"])("focuses a canvas marked with %s", (attribute) => {
    const canvas = canvasWith(attribute);
    focusMapCanvasWhenReady(true);
    expect(document.activeElement).toBe(canvas);
    expect(canvas.dataset.keyboardFocus).toBe("true");
  });

  it("waits for the map that mounts next, and lands as its canvas mounts", () => {
    focusMapCanvasWhenReady(true);
    const canvas = canvasWith("data-surface-role");
    expect(document.activeElement).not.toBe(canvas);
    landMapCanvasFocus(canvas);
    expect(document.activeElement).toBe(canvas);
    expect(canvas.dataset.keyboardFocus).toBe("true");
  });

  it("lets the person's next press drop a wait that has not landed", () => {
    focusMapCanvasWhenReady();
    document.dispatchEvent(new Event("pointerdown"));
    const canvas = canvasWith("data-role");
    landMapCanvasFocus(canvas);
    expect(document.activeElement).not.toBe(canvas);
  });
});
