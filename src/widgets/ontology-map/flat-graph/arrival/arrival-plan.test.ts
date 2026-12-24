import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { cameraOn, model, TOKENS } from "@/tests/helpers/map-motion/flat-frames";
import type { DialFrameInput } from "../../dial/dial-shapes";
import type { OntologyMapTokens } from "../../tokens/read-map-tokens";
import { agentPlan } from "../agent/agent-plan";
import { paintFlatGraphFrame } from "../frame";
import { carryDrawnMarks } from "../frame/plan";
import { framePlan } from "../frame/state";
import { ArrivalMotion } from "./arrival-motion";
import { arrivalPlan, lastDrawnMarks, lastDrawnNameBoxes } from "./arrival-plan";
import type { MapChange } from "./map-change";

const TEAL = "#3fbfae";
const mapTokens = { canvasBgNear: "#101014", amberHub: "#d4b478", agentRead: "#ececf0", agentReadEarlier: "#b5b7bd", recentChange: TEAL, recentChangeName: "#7fdccf" } as unknown as OntologyMapTokens;
const SAVED_AT = 5_000;
const LANDED = SAVED_AT + 1_000;

/** Frames of one world after a save brought `change`, at times counted from the save. */
function after(change: Partial<MapChange>, zoom = 1) {
  const arrival = new ArrivalMotion(() => {});
  const paint = cameraOn(null, {});
  const at = (now: number, over: Partial<DialFrameInput> = {}) => paintFlatGraphFrame(paint(zoom, { now, mapTokens, arrival: arrival.showing(), ...over }), TOKENS);
  at(SAVED_AT);
  arrival.arrive({ born: [], related: [], removed: [], unrelated: [], ...change }, SAVED_AT);
  open.push(arrival);
  return at;
}
const open: ArrivalMotion[] = [];

const capability = [...model.capabilityById.values()].find((cap) => cap.elementIds.length > 1)!;
const owner = model.domainOf.get(capability.id)!;
const element = capability.elementIds[0]!;
const far = [...model.capabilityById.keys()].find((id) => model.domainOf.get(id) !== owner)!;
const relation = { key: "new", from: capability.id, to: far };
const discOf = (id: string) => framePlan.discs.find((disc) => disc.id === id)!;
const restingLine = () => {
  const { x, y } = discOf(capability.id);
  return framePlan.segments.find((line) => Math.hypot(line.x1 - x, line.y1 - y) < 0.01);
};
const named = () => framePlan.names.filter((name) => !name.fading && name.ink > 0.5).map(({ name }) => name.id);

describe("a save's new marks on a drawn frame", () => {
  beforeEach(() => { after({})(0); });
  afterEach(() => { for (const arrival of open.splice(0)) arrival.stop(); });

  it("grows a teal line from the domain toward the new concept, over no resting line", () => {
    const at = after({ born: [{ id: capability.id, owner }] });
    expect(restingLine()?.alpha).toBeGreaterThan(0);
    at(SAVED_AT + 120);
    const [line] = arrivalPlan.lines;
    const domain = framePlan.domains.find((disc) => disc.id === owner)!;
    expect(line).toMatchObject({ from: { x: domain.x, y: domain.y }, ink: TEAL });
    const share = Math.hypot(line!.to.x - domain.x, line!.to.y - domain.y) / Math.hypot(discOf(capability.id).x - domain.x, discOf(capability.id).y - domain.y);
    expect(share).toBeGreaterThan(0);
    expect(share).toBeLessThan(1);
    expect(restingLine()?.alpha ?? 0).toBe(0);
  });

  it("draws no disc until the line has nearly reached its place, then a teal one", () => {
    const at = after({ born: [{ id: capability.id, owner }] });
    at(SAVED_AT + 200);
    expect(agentPlan.discs.get(discOf(capability.id))).toMatchObject({ size: 0 });
    at(LANDED);
    expect(agentPlan.discs.get(discOf(capability.id))).toMatchObject({ size: 1, core: TEAL, rim: TEAL });
  });

  it("shows a new concept the zoom hides as a teal rim on the capability that holds it", () => {
    after({ born: [{ id: element, owner: capability.id }] }, 0.2)(LANDED);
    expect(framePlan.dots.some((dot) => dot.id === element)).toBe(false);
    expect(agentPlan.discs.get(discOf(capability.id))).toMatchObject({ core: discOf(capability.id).hue, rim: TEAL, size: 1 });
  });

  it("draws a new relation from its source, and leaves it to the person's own selection of an end", () => {
    const at = after({ related: [relation] });
    at(SAVED_AT + 400);
    expect(arrivalPlan.relations).toMatchObject([{ key: "new", ink: TEAL }]);
    expect(arrivalPlan.relations[0]!.reach).toBeLessThan(1);
    at(SAVED_AT + 420, { focusedNodeId: capability.id });
    expect(arrivalPlan.relations).toEqual([]);
  });

  it("hands the light layer the relation just drawn, once it is whole", () => {
    const at = after({ related: [relation] });
    expect(at(SAVED_AT + 400).light?.attentionKey).not.toContain("arrival");
    expect(at(SAVED_AT + 900).light).toMatchObject({ attentionKey: `arrival:${SAVED_AT}`, chords: [{ key: "new" }] });
  });

  it("leaves a removed concept's outline where it stood, and lets no other name into its room until it goes", () => {
    const plain = after({});
    plain(SAVED_AT + 1_000);
    const taken = named().find((id) => model.capabilityById.has(id))!;
    const stood = lastDrawnMarks().get(taken)!;
    const at = after({ removed: [{ id: "gone", ...stood }] });
    at(SAVED_AT + 1_000);
    expect(arrivalPlan.outlines).toHaveLength(1);
    expect(arrivalPlan.outlines[0]!.name.length).toBeGreaterThan(0);
    expect(named()).not.toContain(taken);
    at(SAVED_AT + 2_100);
    at(SAVED_AT + 3_000);
    expect(arrivalPlan.outlines).toEqual([]);
    expect(named()).toContain(taken);
  });

  it("clears an outline a new concept lands on", () => {
    const { x, y, r } = lastDrawnMarks().get(capability.id)!;
    after({ born: [{ id: capability.id, owner }], removed: [{ id: "gone", x, y, r, name: [] }] })(LANDED);
    expect(arrivalPlan.outlines).toEqual([]);
  });

  it("measures each drawn name in map units, the same on a map that stands still", () => {
    const at = after({});
    at(SAVED_AT + 1_000);
    const first = [...lastDrawnNameBoxes()];
    at(SAVED_AT + 1_016);
    expect(first.length).toBeGreaterThan(0);
    expect([...lastDrawnNameBoxes()]).toEqual(first);
  });

  it("lets a name fade across the swap to the world a save built", () => {
    const [before, next] = [{}, {}];
    const inks = (world: object, now: number, carried: boolean) => {
      const paint = cameraOn(null, world);
      if (carried) carryDrawnMarks(before, world);
      paintFlatGraphFrame(paint(1, { now, mapTokens, nameObstacles: [{ minX: -1e5, maxX: 1e5, minY: -1e5, maxY: 1e5 }] }), TOKENS);
      return framePlan.names.filter(({ name, ink }) => model.capabilityById.has(name.id) && ink > 0.1).length;
    };
    for (let i = 0; i < 40; i += 1) paintFlatGraphFrame(cameraOn(null, before)(1, { now: SAVED_AT + i * 16, mapTokens }), TOKENS);
    expect(inks({}, SAVED_AT + 656, false)).toBe(0);
    expect(inks(next, SAVED_AT + 656, true)).toBeGreaterThan(0);
  });
});
