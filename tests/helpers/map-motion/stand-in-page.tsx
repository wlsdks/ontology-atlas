import type { Ref } from "react";
import { vi } from "vitest";

import { clearOntologyMapTokensCache } from "@/widgets/ontology-map/tokens/read-map-tokens";

import { askLayoutProgramSync } from "../../../scripts/design/look/layout-program.mjs";
import { productCssNames, productCssValue } from "./product-css";
import { silentContext } from "./silent-canvas";
import { stopClock } from "./simulated-clock";

/**
 * What a browser supplies to a mounted map and jsdom lacks, stood in for: the clock is stepped a
 * frame at a time (`simulated-clock.ts`), the canvas draws nothing and measures with the recorded
 * widths of the app's font, every element stands where `boxOf` says, and the app's own Rust code
 * answers the layouts. `vi.unstubAllGlobals` and `vi.restoreAllMocks` take it all away.
 */

export type Box = { x: number; y: number; width: number; height: number };
export type Lanes = Record<"left" | "right" | "top" | "bottom", number>;
export type ChromeBoxes = readonly { roles: Record<string, string>; box: Box; takesPointer: boolean; controls: readonly Box[]; testId: string | null }[];

const NO_BOX: Box = { x: 0, y: 0, width: 0, height: 0 };
const placed = new WeakMap<Element, Box>();
const standAt = (box: Box): Ref<HTMLDivElement> => (element) => { if (element) placed.set(element, box); };
const rectOf = ({ x, y, width, height }: Box) => ({ x, y, width, height, left: x, top: y, right: x + width, bottom: y + height, toJSON: () => null }) as DOMRect;

/** The chrome round a map as elements the map's own measuring reads: their roles, boxes and which take the pointer. */
export function Chrome({ boxes }: { boxes: ChromeBoxes }) {
  return boxes.map(({ roles, box, takesPointer, controls }, i) => (
    <div key={i} ref={standAt(box)} {...roles} style={{ pointerEvents: takesPointer ? "auto" : "none" }}>
      {controls.map((control, c) => <span key={c} ref={standAt(control)} style={{ pointerEvents: "auto" }} />)}
    </div>
  ));
}

export function standInForPage({ boxOf, lanes, reducedMotion, context = () => silentContext(), layOut = async (body) => askLayoutProgramSync(body) }: {
  /** Where an element of the map stands; `null` for one the test does not place. */
  boxOf: (element: Element) => Box | null;
  lanes: () => Lanes;
  reducedMotion: boolean;
  context?: (canvas: HTMLCanvasElement) => CanvasRenderingContext2D;
  /** What answers a layout request: the app's own Rust code, or a test that holds, counts or refuses it first. */
  layOut?: (body: Uint8Array) => Promise<Uint8Array>;
}) {
  const clock = stopClock();
  const root = document.documentElement;
  for (const name of productCssNames()) root.style.setProperty(name, productCssValue(name));
  const setLanes = () => { for (const [side, px] of Object.entries(lanes())) root.style.setProperty(`--map-safe-inset-${side}`, String(px)); };
  setLanes();
  clearOntologyMapTokensCache();
  window.history.replaceState(null, "", "/en/topology/?e2e=1");
  vi.stubGlobal("isTauri", true);
  vi.stubGlobal("__TAURI_INTERNALS__", {
    invoke: async (command: string, body: Uint8Array) => {
      if (command !== "open_vault_layout") throw new Error(`the stand-in page answers no ${command}`);
      return (await layOut(body)).buffer;
    },
  });
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: reducedMotion && query.includes("reduced-motion"), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function contextOf(this: HTMLCanvasElement, kind: string) {
    return kind === "2d" ? context(this) : null;
  } as never);
  const boxReads = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function boxed(this: Element) {
    return rectOf(boxOf(this) ?? placed.get(this) ?? NO_BOX);
  });
  const sizeObservers = new Set<{ told: boolean; report: () => void }>();
  vi.stubGlobal("ResizeObserver", class {
    private readonly entry: { told: boolean; report: () => void };
    constructor(callback: () => void) { this.entry = { told: true, report: callback }; }
    observe() { this.entry.told = false; sizeObservers.add(this.entry); }
    unobserve() {}
    disconnect() { sizeObservers.delete(this.entry); }
  });
  clock.afterEachFrame(() => {
    for (const entry of sizeObservers) if (!entry.told) { entry.told = true; entry.report(); }
  });
  return {
    clock,
    setLanes,
    /** Times an element's box has been read since the page opened. */
    boxReads: () => boxReads.mock.calls.length,
    /** Every box may have changed: each size observer hears of it after the next frame. */
    boxesChanged: () => { for (const entry of sizeObservers) entry.told = false; },
  };
}
