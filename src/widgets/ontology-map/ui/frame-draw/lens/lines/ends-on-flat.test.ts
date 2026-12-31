import { afterEach, describe, expect, it } from "vitest";
import { cameraOn, drawnAtOnce, model, W } from "../../../../../../../tests/helpers/map-motion/flat-frames";
import { clearDialFrame } from "../../../../dial/frame/frame";
import { lastDomainDiscs, lastDrawnDiscs, lastDrawnDots, lastStandOf } from "../../../../flat-graph/frame";

afterEach(() => clearDialFrame());

describe("where a line's end stands", () => {
  it("is the end's own mark, a domain's too, wherever the camera looks", () => {
    const camera = cameraOn(null, {});
    drawnAtOnce(camera, {}, 0, 1);
    const capability = lastDrawnDiscs()[0]!;
    expect(lastStandOf(capability.id)).toMatchObject({ id: capability.id, x: capability.x, y: capability.y, r: capability.r });
    const domain = lastDomainDiscs()[0]!;
    expect(lastStandOf(domain.id)).toMatchObject({ id: domain.id, x: domain.x, y: domain.y, r: domain.r });
    const elsewhere = lastDrawnDiscs().find(({ x }) => Math.abs(x - capability.x) > W / 4)!;
    drawnAtOnce(cameraOn(elsewhere.id, {}), {}, 5000, 30);
    expect(lastDrawnDiscs().some(({ id }) => id === capability.id), "off the screen, the frame lists no disc").toBe(false);
    expect(Math.abs(lastStandOf(capability.id)!.x - W / 2)).toBeGreaterThan(W);
  });

  it("is the concept that holds an element the zoom folds away", () => {
    drawnAtOnce(cameraOn(null, {}), {}, 0, 0.3);
    expect(lastDrawnDots()).toEqual([]);
    const [element, holder] = [...model.capabilityOf][0]!;
    const held = lastStandOf(holder)!;
    expect(held.id).toBe(holder);
    expect(lastStandOf(element)).toEqual(held);
    expect(lastStandOf("element:nowhere")).toBeNull();
  });
});
