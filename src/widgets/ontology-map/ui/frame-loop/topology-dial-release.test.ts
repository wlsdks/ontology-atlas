import { describe, expect, it } from "vitest";

import { dialReleaseHoming, simulationAt } from "./topology-dial-release";
import type { TopologyWorld } from "../world/topology-world";

const node = (id: string, x: number, y: number) => ({ id, x, y }) as TopologyWorld["nodes"][number];

describe("dialReleaseHoming", () => {
  it("springs only displaced nodes back to their scene slot", () => {
    const world = { nodes: [node("a", 90, 40), node("b", 10.2, 0)], edges: [] };
    const slots = new Map([["a", { x: 20, y: 0 }], ["b", { x: 10, y: 0 }]]);
    const homing = dialReleaseHoming(world, slots, new Map(), null);
    expect([...homing.override.keys()]).toEqual(["a"]);
    expect(homing.override.get("a")).toEqual({ x: 20, y: 0 });
    expect(homing.springs.has("b")).toBe(false);
  });
});

describe("simulationAt", () => {
  const world = { nodes: [node("a", 90, 40), node("b", 10, 0)], edges: [] };
  const slots = new Map([["a", { x: 20, y: 0 }]]);

  it("puts each concept at its slot, or where the map draws it", () => {
    const sim = simulationAt(null, world, slots);
    expect(Object.fromEntries(sim.positions())).toEqual({ a: { x: 20, y: 0 }, b: { x: 10, y: 0 } });
  });

  it("seeds the simulation it is given again, with the hand off it", () => {
    const sim = simulationAt(null, world, null);
    sim.pin("a", 300, 300);
    expect(simulationAt(sim, world, slots)).toBe(sim);
    sim.movePin(500, 500);
    expect(sim.positions().get("a")).toEqual({ x: 20, y: 0 });
  });
});
