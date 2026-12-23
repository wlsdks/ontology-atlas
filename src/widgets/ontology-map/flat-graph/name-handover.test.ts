import { afterEach, expect, it } from "vitest";

import { W, H, FRAME_MS, TOKENS, alsoOnWitnessedShape, cameraOn, model, settleAt } from "../../../../tests/helpers/map-motion/flat-frames";
import { clearDialFrame, describeLastDialFrame } from "../dial/frame/frame";
import { paintFlatGraphFrame } from "./frame";

afterEach(() => clearDialFrame());

/** Two rows this near each other read as one name. */
const SAME_PLACE_PX = 1.5;
/** Two rows of one name past this read as two; a plain cross-fade meets near 0.47. */
const READS_TWICE_INK = 0.3;

/** Concepts whose name the last frame wrote twice, both strong enough to read. */
function writtenTwice(): string[] {
  const probe = describeLastDialFrame(W, H)!;
  const names = [...probe.texts, ...probe.fadingTexts].filter((n) => n.id !== null && (n.role === "capability" || n.role === "element" || n.role === "domain"));
  const twice: string[] = [];
  names.forEach((n, i) => {
    for (const o of names.slice(i + 1)) {
      if (o.id !== n.id || o.role !== n.role || o.text !== n.text || Math.min(n.alpha, o.alpha) <= READS_TWICE_INK) continue;
      if (Math.hypot(n.box.minX - o.box.minX, n.box.minY - o.box.minY) > SAME_PLACE_PX) twice.push(n.text);
    }
  });
  return twice;
}

alsoOnWitnessedShape(() => {
  it("never writes a name twice while a capability is chosen, the camera moves to it, and it is closed again", () => {
    const twice = new Set<string>();
    for (const id of [...model.capabilityById.keys()].slice(0, 12)) {
      const camera = cameraOn(id, {});
      let now = settleAt(camera, 1, {});
      const walk = (focusedNodeId: string | null, from: number, to: number) => {
        for (let i = 1; i <= 60; i += 1) {
          now += FRAME_MS;
          paintFlatGraphFrame(camera(from + (to - from) * Math.min(1, i / 30), { focusedNodeId, now }), TOKENS);
          for (const text of writtenTwice()) twice.add(`${id} ${focusedNodeId ? "chosen" : "closed"}: ${text}`);
        }
      };
      walk(id, 1, 2.4);
      walk(null, 2.4, 1);
    }
    expect([...twice].slice(0, 6)).toEqual([]);
  });
});
