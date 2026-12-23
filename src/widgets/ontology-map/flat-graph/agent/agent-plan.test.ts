import { beforeEach, describe, expect, it } from "vitest";

import { cameraOn, model } from "@/tests/helpers/map-motion/flat-frames";
import { NO_AGENT_MARKS, type AgentMarks, type AgentRing } from "../../model/ambient/agent-marks/agent-marks";
import type { OntologyMapTokens } from "../../tokens/read-map-tokens";
import { paintFlatGraphFrame } from "../frame";
import { framePlan } from "../frame/state";
import { TOKENS } from "@/tests/helpers/map-motion/flat-frames";
import { AgentMotion } from "./agent-motion";
import { agentPlan } from "./agent-plan";

const TEAL = "#3fbfae";
const WHITE = "#ececf0";
const mapTokens = { canvasBgNear: "#101014", amberHub: "#d4b478", agentRead: WHITE, agentReadEarlier: "#b5b7bd", recentChange: TEAL, recentChangeName: "#7fdccf" } as unknown as OntologyMapTokens;
const domain = [...model.domainById.keys()][0]!;
const capability = [...model.capabilityById.values()].find((cap) => cap.elementIds.length > 1)!;
const element = capability.elementIds[0]!;

const ring = (concept: string, state: AgentRing["state"] = "finished") => ({ agentId: "a", agentName: null, concept, state, callId: "1", verb: "reading", file: null, count: 1 }) as AgentRing;
const marks = (more: Partial<AgentMarks>): AgentMarks => ({ ...NO_AGENT_MARKS, runs: [{ agentId: "a", agentName: "A", turnId: "t", phase: "running", changed: [], mapped: 1 }], ...more });

/** The frame a map at rest draws with `told` already on it. */
function drawn(told: AgentMarks, over: Parameters<ReturnType<typeof cameraOn>>[1] = {}, zoom = 1) {
  const motion = new AgentMotion(() => {});
  motion.rest(told);
  paintFlatGraphFrame(cameraOn(null, {})(zoom, { now: 5000, mapTokens, agent: motion, ...over }), TOKENS);
  return motion;
}
const discOf = (id: string) => [...framePlan.discs, ...framePlan.domains].find((disc) => disc.id === id)!;
const tintOf = (id: string) => agentPlan.discs.get(discOf(id));

beforeEach(() => drawn(NO_AGENT_MARKS));

describe("the agents' marks on a drawn frame", () => {
  it("draws nothing without them", () => {
    expect(agentPlan.discs.size + agentPlan.dots.size + agentPlan.circles.length + agentPlan.trips.length).toBe(0);
  });

  it("turns a read concept white and a changed one teal, with a wider rim", () => {
    drawn(marks({ read: new Map([[capability.id, "newest"]]) }));
    expect(tintOf(capability.id)).toMatchObject({ core: WHITE, rim: WHITE });
    drawn(marks({ read: new Map([[capability.id, "newest"]]), changed: new Map([[capability.id, "itself"]]) }));
    expect(tintOf(capability.id)).toMatchObject({ core: TEAL, rim: TEAL, rimPx: 2 });
  });

  it("rims a concept something inside changed, and leaves its core its own", () => {
    drawn(marks({ changed: new Map([[domain, "inside"]]) }));
    expect(tintOf(domain)).toMatchObject({ core: discOf(domain).hue, rim: TEAL });
  });

  it("lends a hidden element's marks to the capability that holds it", () => {
    drawn(marks({ read: new Map([[element, "newest"]]) }), {}, 0.2);
    expect(framePlan.dots.some((dot) => dot.id === element)).toBe(false);
    expect(tintOf(capability.id)).toMatchObject({ core: WHITE });
    drawn(marks({ changed: new Map([[element, "itself"]]) }), {}, 0.2);
    expect(tintOf(capability.id)).toMatchObject({ core: discOf(capability.id).hue, rim: TEAL });
  });

  it("brings the element a ring stands on out of its closed group", () => {
    const motion = drawn(marks({ rings: [ring(element, "open")] }), {}, 0.2);
    expect(framePlan.dots.some((dot) => dot.id === element)).toBe(true);
    expect(motion.spots.get("a")!.drawn).toBe(true);
  });

  it("rings a concept outside the person's own ring when it is the one they chose", () => {
    drawn(marks({ rings: [ring(capability.id, "open")] }), { focusedNodeId: capability.id });
    const [circle] = agentPlan.circles;
    expect(framePlan.selection).not.toBeNull();
    expect(circle!.r - circle!.px / 2).toBeGreaterThan(framePlan.selection!.r + TOKENS.paint.selectedRingPx / 2);
  });

  it("draws what was read at full ink on a map whose marks rest below it", () => {
    drawn(marks({ read: new Map([[capability.id, "newest"]]) }));
    expect(discOf(capability.id).ink).toBeLessThan(0.9);
    expect(agentPlan.discs.get(discOf(capability.id))).toMatchObject({ coreInk: 1, rimInk: 1 });
  });

  it("keeps a changed concept above half its ink whatever the person looks at", () => {
    const far = [...model.capabilityById.keys()].find((id) => model.domainOf.get(id) !== model.domainOf.get(capability.id))!;
    drawn(marks({ changed: new Map([[far, "itself"]]) }), { focusedNodeId: capability.id });
    expect(agentPlan.discs.get(discOf(far))!.rimInk).toBeGreaterThanOrEqual(0.5);
  });

  it("draws nothing for a concept the map does not hold, and says its ring stands nowhere", () => {
    const motion = drawn(marks({ read: new Map([["gone", "newest"]]), changed: new Map([["gone", "itself"]]), rings: [ring("gone")] }));
    expect(agentPlan.discs.size + agentPlan.circles.length).toBe(0);
    expect(motion.spots.get("a")!.drawn).toBe(false);
  });

  it("draws one ring where two agents stand on one concept", () => {
    drawn(marks({ rings: [ring(capability.id), { ...ring(capability.id), agentId: "b" }] }));
    expect(agentPlan.circles).toHaveLength(1);
  });
});
