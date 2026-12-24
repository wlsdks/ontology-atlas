import { afterEach, expect, it } from "vitest";

import type { DialFrameInput } from "../dial/dial-shapes";
import { W, H, FRAME_MS, TOKENS, model, layout, alsoOnWitnessedShape, type Mark, cameraOn, UNPROBED, framesUntilSettled, drawnAtOnce, type Probe, INSET_PX } from "../../../../tests/helpers/map-motion/flat-frames";
import { clearDialFrame, describeLastDialFrame } from "../dial/frame/frame";
import { segmentCrossesBox } from "./names/lit-lines";
import { linesCross } from "./names/lit-lines.fixture";
import { stepScale, zoomStep } from "./names/zoom-step";
import { domainStarIds } from "./open-star";

afterEach(() => clearDialFrame());

alsoOnWitnessedShape(() => {
  /** How far a member's disc stands left of the panel for its name to be asked for: room for a name's gap. */
  const PANEL_GAP_PX = 20;

  it.each(["domain:human-workbench", "domain:code-evidence", "domain:meaning-layer", "domain:agent-access"])(
    "names each member of the opened %s star beside a panel on a side clear of the panel",
    (domainId) => {
      const { capabilities } = domainStarIds(model, domainId);
      const camera = cameraOn(domainId, {});
      const panel = { minX: W / 2 + 60, maxX: W, minY: 0, maxY: H };
      const rest = drawnAtOnce(camera, { nameObstacles: [panel] }, 0, 1);
      framesUntilSettled(camera, { focusedNodeId: domainId, nameObstacles: [panel] }, UNPROBED, rest.end + FRAME_MS, 1, 2.5, 600);
      const { texts, discs } = describeLastDialFrame(W, H)!;
      const clearOfPanel = capabilities.filter((id) => discs.some((d) => d.id === id && d.x > INSET_PX && d.x + d.r < panel.minX - PANEL_GAP_PX && d.y > INSET_PX && d.y < H - INSET_PX));
      expect(clearOfPanel.filter((id) => !texts.some((t) => t.id === id && t.role === "capability"))).toEqual([]);
      expect(texts.filter((t) => capabilities.includes(t.id ?? "") && t.box.maxX > panel.minX).map((t) => t.text)).toEqual([]);
    },
  );

  it.each(["domain:human-workbench", "domain:code-evidence", "domain:meaning-layer", "domain:agent-access"])(
    "draws each member name of the opened %s star inside the free map by the frame margin, or not at all",
    (domainId) => {
      const { capabilities } = domainStarIds(model, domainId);
      const camera = cameraOn(domainId, {});
      const free = { minX: 0, minY: 0, maxX: W / 2 + 60, maxY: H };
      const rest = drawnAtOnce(camera, { freeRect: free }, 0, 1);
      framesUntilSettled(camera, { focusedNodeId: domainId, freeRect: free }, UNPROBED, rest.end + FRAME_MS, 1, 2.5, 600);
      const margin = TOKENS.paint.frameMarginPx;
      const { texts } = describeLastDialFrame(W, H)!;
      const outside = texts.filter((t) => capabilities.includes(t.id ?? "") && (t.box.minX < free.minX + margin || t.box.maxX > free.maxX - margin || t.box.minY < free.minY + margin || t.box.maxY > free.maxY - margin));
      expect(outside.map((t) => t.text)).toEqual([]);
    },
  );

  it.each(["domain:human-workbench", "domain:code-evidence", "domain:meaning-layer", "domain:agent-access"])(
    "names each member of the opened %s star whose disc stands inside the free map, its name kept inside it along its row",
    (domainId) => {
      const { capabilities } = domainStarIds(model, domainId);
      const margin = TOKENS.paint.frameMarginPx;
      const unnamed: string[] = [];
      for (const edge of [-60, 0, 60, 120, 180, 240]) {
        const camera = cameraOn(domainId, {});
        const free = { minX: 0, minY: 0, maxX: W / 2 + edge, maxY: H };
        const rest = drawnAtOnce(camera, { freeRect: free }, 0, 1);
        framesUntilSettled(camera, { focusedNodeId: domainId, freeRect: free }, UNPROBED, rest.end + FRAME_MS, 1, 2.5, 600);
        const { texts, discs } = describeLastDialFrame(W, H)!;
        const inside = capabilities.filter((id) => discs.some((d) => d.id === id && d.x > INSET_PX && d.x + d.r < free.maxX - margin && d.y > INSET_PX && d.y < H - INSET_PX));
        unnamed.push(...inside.filter((id) => !texts.some((t) => t.id === id && t.role === "capability")).map((id) => `${id} with the free map ending ${edge} px past the middle`));
      }
      expect(unnamed).toEqual([]);
    },
  );

  /** Where each member name in `ids` the last frame drew stands from its disc. */
  function nameOffsets(ids: readonly string[]): Map<string, string> {
    const { texts, discs } = describeLastDialFrame(W, H)!;
    return new Map(texts.filter((t) => t.role === "capability" && ids.includes(t.id ?? "")).map((t) => {
      const d = discs.find((x) => x.id === t.id)!;
      return [t.id!, `${Math.round(t.box.minX - d.x)},${Math.round(t.box.minY - d.y)}`];
    }));
  }

  type Box4 = Probe["texts"][number]["box"];

  /** The four sides of `disc`'s row a name `w` by `h` px may stand on, each padded by twice the name pad: right, left, below, above. */
  function rowSides(disc: Mark, w: number, h: number): Box4[] {
    const P = TOKENS.paint;
    const x = disc.r + P.nameGapPx;
    const pad = P.namePadPx * 2;
    const box = (dx0: number, dy0: number) => ({ minX: disc.x + dx0 - pad, maxX: disc.x + dx0 + w + pad, minY: disc.y + dy0 - pad, maxY: disc.y + dy0 + h + pad });
    return [box(x, -h / 2), box(-x - w, -h / 2), box(-w / 2, x), box(-w / 2, -x - h)];
  }

  const markUnder = (b: Box4, m: Mark) => Math.hypot(Math.max(b.minX - m.x, 0, m.x - b.maxX), Math.max(b.minY - m.y, 0, m.y - b.maxY)) < m.r;

  /**
   * Each name in `moved` the last frame drew across the line from its domain while a side on its row was
   * clear of every line from the domain, of names, of discs not its own and grown dots, and inside the
   * free map by the margin, with the sides that were clear.
   */
  function namesOnSpokes(domainId: string, capabilities: readonly string[], moved: ReadonlySet<string>, free: { minX: number; minY: number; maxX: number; maxY: number }): { id: string; text: string; w: number; h: number; clear: number[] }[] {
    const { texts, discs, glyphs, strips } = describeLastDialFrame(W, H)!;
    const P = TOKENS.paint;
    const hub = discs.find((d) => d.id === domainId)!;
    const spokes = capabilities.flatMap((id) => discs.filter((d) => d.id === id)).map((d) => [hub.x, hub.y, d.x, d.y] as const);
    // The domain's own dependency lines run through its star to its disc, so a side one crosses is no clear side.
    const curves = strips.map((s) => Float64Array.from({ length: 26 }, (_, k) => {
      const t = Math.floor(k / 2) / 12;
      const [a, c, b] = k % 2 === 0 ? [s.ax, s.cx, s.bx] : [s.ay, s.cy, s.by];
      return (1 - t) ** 2 * a + 2 * (1 - t) * t * c + t * t * b;
    }));
    const onLine = (b: Box4) => spokes.some(([x0, y0, x1, y1]) => segmentCrossesBox(x0, y0, x1, y1, b)) || linesCross(curves, b);
    const breaches: { id: string; text: string; w: number; h: number; clear: number[] }[] = [];
    for (const t of texts.filter((x) => x.role === "capability" && moved.has(x.id ?? ""))) {
      const disc = discs.find((d) => d.id === t.id)!;
      if (!segmentCrossesBox(hub.x, hub.y, disc.x, disc.y, t.box)) continue;
      const w = t.box.maxX - t.box.minX;
      const h = t.box.maxY - t.box.minY;
      const clear = rowSides(disc, w, h).flatMap((b, k) => (!onLine(b)
        && b.minX >= free.minX + P.frameMarginPx && b.maxX <= free.maxX - P.frameMarginPx && b.minY >= free.minY + P.frameMarginPx && b.maxY <= free.maxY - P.frameMarginPx
        && !texts.some((o) => o !== t && Math.min(b.maxX, o.box.maxX) > Math.max(b.minX, o.box.minX) && Math.min(b.maxY, o.box.maxY) > Math.max(b.minY, o.box.minY))
        && !discs.some((d) => d.id !== t.id && markUnder(b, d)) && !glyphs.some((g) => g.grown && markUnder(b, g)) ? [k] : []));
      if (clear.length > 0) breaches.push({ id: t.id!, text: t.text, w, h, clear });
    }
    return breaches;
  }

  /**
   * Whether one of `sides` of member `id`'s row stays clear of discs not its own and of grown dots at the
   * low end, the middle and the high end of the zoom step the camera rests in at `zoom`, the opened star
   * framed as `over` frames it. Admission holds a member's side for a whole zoom step, so a side a dot
   * grows under higher in the same step is no clear side.
   */
  function sideClearAcrossStep(domainId: string, star: ReadonlySet<string>, over: Partial<DialFrameInput>, zoom: number, id: string, w: number, h: number, sides: readonly number[]): boolean {
    const steps = TOKENS.paint.zoomStepsPerOctave;
    const scale = cameraOn(domainId, {})(zoom, {}).scale;
    const fit = scale / zoom;
    const step = zoomStep(scale, steps);
    const open = sides.slice();
    for (const z of [step - 0.49, step, step + 0.49].map((s) => stepScale(s, steps) / fit)) {
      const camera = cameraOn(domainId, {});
      const rest = drawnAtOnce(camera, { ...over, focusedNodeId: null }, 0, 1);
      framesUntilSettled(camera, over, UNPROBED, rest.end + FRAME_MS, 1, z, 600);
      const { discs, glyphs } = describeLastDialFrame(W, H)!;
      const row = rowSides(discs.find((d) => d.id === id)!, w, h);
      for (let i = open.length - 1; i >= 0; i -= 1) {
        const b = row[open[i]!]!;
        if (discs.some((d) => d.id !== id && markUnder(b, d)) || glyphs.some((g) => g.grown && markUnder(b, g))) open.splice(i, 1);
      }
    }
    return open.length > 0;
  }

  it.each(["domain:human-workbench", "domain:code-evidence", "domain:meaning-layer", "domain:agent-access"])(
    "moves a member of the opened %s star whose side leaves the free map off the line from its domain while a side on its row is clear, the panel closed or open",
    (domainId) => {
      const { capabilities, elements } = domainStarIds(model, domainId);
      const star = new Set([domainId, ...capabilities, ...elements]);
      const lens = { contextAlphas: new Map([...layout.positions.keys()].map((id) => [id, 1])) };
      const breaches: string[] = [];
      /** Where each member's name stands from its disc once the star opens at `zoom` with `freeRect` the free map. */
      const openedOffsets = (over: Partial<DialFrameInput>, zoom: number, freeRect: DialFrameInput["freeRect"]) => {
        const camera = cameraOn(domainId, {});
        const rest = drawnAtOnce(camera, { ...over, freeRect }, 0, 1);
        framesUntilSettled(camera, { ...over, focusedNodeId: domainId, freeRect }, UNPROBED, rest.end + FRAME_MS, 1, zoom, 300);
        return nameOffsets(capabilities);
      };
      for (const over of [{}, lens]) {
        for (const zoom of [1.8, 2, 2.5, 3.2]) {
          // The whole canvas left free is every edge's baseline, so it opens once a zoom.
          const whole = openedOffsets(over, zoom, { minX: 0, minY: 0, maxX: W, maxY: H });
          for (const edge of [0, 30, 60, 120, 180, 240]) {
            const free = { minX: 0, minY: 0, maxX: W / 2 + edge, maxY: H };
            const narrowed = openedOffsets(over, zoom, free);
            const moved = new Set([...narrowed].filter(([id, at]) => whole.get(id) !== at).map(([id]) => id));
            for (const b of namesOnSpokes(domainId, capabilities, moved, free)) {
              if (!sideClearAcrossStep(domainId, star, { ...over, focusedNodeId: domainId, freeRect: free }, zoom, b.id, b.w, b.h, b.clear)) continue;
              breaches.push(`${b.text} at ${zoom} with the free map ending ${edge} px past the middle${over === lens ? ", panel open" : ""}`);
            }
          }
        }
      }
      expect(breaches).toEqual([]);
    },
  );
});
