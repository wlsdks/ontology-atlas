import { afterEach, describe, expect, it } from "vitest";

import { cameraOn, drawnAtOnce, H, W } from "../../../../../../tests/helpers/map-motion/flat-frames";
import { clearDialFrame, describeLastDialFrame } from "../../../dial/frame/frame";

afterEach(() => clearDialFrame());

describe("a name under a rank tag", () => {
  it("moves off the tag or goes, unless the lens counts its concept, whose name keeps its place", () => {
    const camera = cameraOn(null, {});
    const first = drawnAtOnce(camera, {}, 0, 1);
    const counted0 = describeLastDialFrame(W, H)!.texts.find((t) => t.role === "capability" && t.id)!;
    const lensTails = new Map([[counted0.id!, 1]]);
    // The lens's count is on before the tags come, so the counted name has its place already.
    const rest = drawnAtOnce(camera, { lensTails }, first.end + 1000, 1);
    const names = describeLastDialFrame(W, H)!.texts.filter((t) => t.role === "capability" && t.id);
    const counted = names.find((t) => t.id === counted0.id)!;
    const plain = names.find((t) => t.id !== counted0.id)!;
    const tagOn = (box: { minX: number; maxX: number; minY: number; maxY: number }) => {
      const x = (box.minX + box.maxX) / 2;
      const y = (box.minY + box.maxY) / 2;
      return { minX: x - 7, maxX: x + 7, minY: y - 7, maxY: y + 7 };
    };
    const tag = tagOn(plain.box);
    drawnAtOnce(camera, { lensTagBoxes: [tag, tagOn(counted.box)], lensTails }, rest.end + 1000, 1);
    const texts = describeLastDialFrame(W, H)!.texts;
    const covers = (b: { minX: number; maxX: number; minY: number; maxY: number }) => b.minX < tag.maxX && b.maxX > tag.minX && b.minY < tag.maxY && b.maxY > tag.minY;
    expect(texts.filter((t) => t.id === plain.id && covers(t.box)), "an uncounted name gives way").toEqual([]);
    expect(texts.find((t) => t.id === counted.id)?.box, "a counted name keeps its place").toEqual(counted.box);
  });
});
