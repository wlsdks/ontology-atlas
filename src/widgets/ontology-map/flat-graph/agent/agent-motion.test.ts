import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NO_AGENT_MARKS, type AgentMarks, type AgentRing } from "../../model/ambient/agent-marks/agent-marks";
import { AgentMotion, TAG_AFTER_MS, TAG_KEPT_MS, WAVE_PLACES } from "./agent-motion";

/** A sixtieth of a second in whole milliseconds, which the fake clock steps by. */
const FRAME = 17;

const ringOn = (concept: string, callId: string, more: Partial<AgentRing> = {}): AgentRing =>
  ({ agentId: "a", agentName: null, concept, state: "open", callId, verb: "reading", file: null, count: 1, ...more }) as AgentRing;

let mapped = 0;
function marks(ring: AgentRing | AgentRing[] | null, more: Partial<AgentMarks> = {}, phase: "running" | "ended" = "running"): AgentMarks {
  const rings = ring === null ? [] : Array.isArray(ring) ? ring : [ring];
  mapped += 1;
  return {
    ...NO_AGENT_MARKS, read: new Map(rings.map((r) => [r.concept, "newest" as const])), rings,
    runs: [{ agentId: "a", agentName: "A", turnId: "t", phase, changed: [], mapped }], ...more,
  };
}

/** A map that paints while the motion asks it to, sixty times a second, and sleeps otherwise. */
function map({ reducedMotion = false, frameMs = FRAME } = {}) {
  let requested = false;
  const motion = new AgentMotion(() => { requested = true; });
  const frames: number[] = [];
  const homes = new Map(Array.from({ length: 60 }, (_, i) => [`c${i}`, { x: i * 10, y: 0 }]));
  const paint = () => {
    frames.push(performance.now());
    motion.step({ now: performance.now(), reducedMotion, homeOf: (id) => homes.get(id), screenOf: () => null, free: { minX: 0, minY: 0, maxX: 800, maxY: 600 }, chrome: [] });
    motion.endFrame();
  };
  const run = (ms: number) => {
    const until = performance.now() + ms;
    while (performance.now() < until) {
      vi.advanceTimersByTime(Math.max(1, Math.min(frameMs, Math.round(until - performance.now()))));
      if (motion.wantsFrame || requested) {
        requested = false;
        paint();
      }
    }
  };
  motion.rest(NO_AGENT_MARKS);
  run(20);
  frames.length = 0;
  return {
    motion, frames, run, paint,
    tell: (told: AgentMarks) => motion.tell(told, performance.now()),
    ring: (agentId = "a") => motion.ringFrames(performance.now()).find((ring) => ring.agentId === agentId),
    ink: (concept: string) => {
      let found = { read: 0, earlier: 0, core: 0, rim: 0 };
      motion.eachInk(performance.now(), (id, ink) => { if (id === concept) found = ink; });
      return found;
    },
  };
}

beforeEach(() => {
  mapped = 0;
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "performance", "Date"] });
});
afterEach(() => vi.useRealTimers());

describe("an agent's ring", () => {
  it("travels to the place a call reads and opens there, the place turning white under it", () => {
    const m = map();
    m.tell(marks(ringOn("c0", "1")));
    m.run(1000);
    m.tell(marks(ringOn("c5", "2")));
    m.run(180);
    expect(m.ring()?.trip?.head).toBeGreaterThan(0.5);
    expect(m.ink("c5").read).toBe(0);
    m.run(400);
    expect(m.ring()).toMatchObject({ concept: "c5", trip: null, share: 1, px: 2, alpha: 1 });
    expect(m.ink("c5").read).toBe(1);
  });

  it("makes at most one trip in 700 ms, to the newest place, and passes over the ones between", () => {
    const m = map();
    m.tell(marks(ringOn("c0", "1")));
    m.run(1000);
    const stood: string[] = [];
    for (let i = 1; i <= 6; i += 1) {
      m.tell(marks(ringOn(`c${i}`, `x${i}`), { read: new Map(Array.from({ length: i }, (_, k) => [`c${k + 1}`, k + 1 === i ? "newest" : "earlier"])) }));
      m.run(100);
      stood.push(m.ring()!.concept);
    }
    expect(stood).toEqual(["c1", "c1", "c1", "c1", "c1", "c1"]);
    expect(m.ink("c3").read).toBeGreaterThan(0);
    m.run(300);
    expect(m.ring()!.concept).toBe("c6");
  });

  it("goes at once to a place that waits for the person, whatever it did last", () => {
    const m = map();
    m.tell(marks(ringOn("c0", "1")));
    m.run(100);
    m.tell(marks(ringOn("c4", "2", { state: "waiting" })));
    m.run(600);
    expect(m.ring()).toMatchObject({ concept: "c4", px: 3, waiting: 1, trip: null });
  });

  it("thins once its call is over, no sooner than its words go, and leaves with the turn", () => {
    const m = map();
    m.tell(marks(ringOn("c0", "1")));
    m.run(100);
    m.tell(marks(ringOn("c0", "1", { state: "finished" })));
    m.run(TAG_KEPT_MS - 150);
    expect(m.ring()!.px).toBe(2);
    m.run(400);
    expect(m.ring()).toMatchObject({ px: 1, alpha: 0.55 });
    m.tell(marks(null, {}, "ended"));
    m.run(300);
    expect(m.ring()).toBeUndefined();
  });

  it("stops gliding while calls come fast, and glides again after three quiet seconds", () => {
    const m = map();
    let glided = 0;
    for (let i = 0; i < 14; i += 1) {
      m.tell(marks(ringOn(`c${i}`, `x${i}`)));
      m.run(100);
      if (i >= 12 && m.ring()?.trip) glided += 1;
      m.run(620);
    }
    expect(glided).toBe(0);
    m.run(3100);
    m.tell(marks(ringOn("c30", "later")));
    m.run(100);
    expect(m.ring()?.trip).toBeTruthy();
  });

  it("starts a trip cut short from where it was, not from the place it never reached", () => {
    const m = map();
    m.tell(marks(ringOn("c0", "1")));
    m.run(1000);
    m.tell(marks(ringOn("c10", "2")));
    m.run(150);
    m.tell(marks(ringOn("c20", "3", { state: "waiting" })));
    m.run(17);
    const start = m.ring()!.trip!.start as { x: number };
    expect(start.x).toBeGreaterThan(0);
    expect(start.x).toBeLessThan(100);
  });
});

describe("what an agent leaves on the map", () => {
  it("lights many places from the ring outwards, the ones past the cap with the last of the wave", () => {
    const m = map();
    m.tell(marks(ringOn("c0", "1")));
    m.run(1000);
    const places = Array.from({ length: 40 }, (_, i) => `c${i + 1}`);
    m.tell(marks(ringOn("c1", "2"), { read: new Map(places.map((id) => [id, "newest"])), bursts: [{ callId: "2", places }] }));
    m.run(150);
    expect(m.ink("c1").read).toBeGreaterThan(m.ink("c5").read);
    expect(m.ink("c40").read).toBe(0);
    m.run(300);
    expect(m.ink("c40").read).toBeCloseTo(m.ink(`c${WAVE_PLACES}`).read, 6);
    expect(m.motion.burstFrames(performance.now())).toHaveLength(40);
  });

  it("keeps what the turn read a moment after it ends, then lets it go slowly", () => {
    const m = map();
    m.tell(marks(ringOn("c0", "1")));
    m.run(1000);
    m.tell(marks(null, {}, "ended"));
    m.run(550);
    expect(m.ink("c0").read).toBe(1);
    m.run(1400);
    expect(m.ink("c0").read).toBe(0);
  });

  it("widens at most three circles, for changes alone", () => {
    const m = map();
    m.tell(marks(ringOn("c0", "1")));
    m.run(100);
    expect(m.motion.wideningFrames(performance.now())).toHaveLength(0);
    m.tell(marks(ringOn("c0", "2"), { changed: new Map([["c1", "itself"], ["c2", "inside"], ["c3", "itself"], ["c4", "itself"], ["c5", "itself"]]) }));
    m.run(100);
    expect(m.motion.wideningFrames(performance.now()).map((circle) => circle.concept)).toEqual(["c3", "c4", "c5"]);
    m.run(700);
    expect(m.ink("c1")).toMatchObject({ core: 1, rim: 1 });
    expect(m.ink("c2")).toMatchObject({ core: 0, rim: 1 });
    expect(m.motion.wideningFrames(performance.now())).toHaveLength(0);
  });

  it("shows marks it finds at rest, moving nothing", () => {
    const m = map();
    m.motion.rest(marks(ringOn("c3", "1", { state: "finished" }), { changed: new Map([["c1", "itself"]]) }));
    m.run(17);
    expect(m.ring()).toMatchObject({ concept: "c3", px: 1, alpha: 0.55, trip: null, share: 1 });
    expect(m.ink("c1").rim).toBe(1);
    expect(m.motion.wantsFrame).toBe(false);
  });
});

describe("the frames an agent costs", () => {
  it("paints one read in at most 48 frames, and nothing while the agent thinks", () => {
    const m = map();
    m.tell(marks(ringOn("c0", "1")));
    m.run(2000);
    m.frames.length = 0;
    m.tell(marks(ringOn("c5", "2")));
    m.run(300);
    m.tell(marks(ringOn("c5", "2", { state: "finished" })));
    m.run(2000);
    expect(m.frames.length).toBeGreaterThan(20);
    expect(m.frames.length).toBeLessThanOrEqual(48);
    m.frames.length = 0;
    m.run(20_000);
    expect(m.frames).toHaveLength(0);
  });

  it("changes state in one frame where the person asked for less motion, and keeps the words' waits", () => {
    const m = map({ reducedMotion: true });
    m.tell(marks(ringOn("c0", "1")));
    m.run(1000);
    m.frames.length = 0;
    m.tell(marks(ringOn("c5", "2"), { changed: new Map([["c1", "itself"]]) }));
    const told = performance.now();
    m.run(17);
    expect(m.ring()).toMatchObject({ concept: "c5", trip: null, share: 1, px: 2 });
    expect(m.ink("c5").read).toBe(1);
    expect(m.motion.wideningFrames(performance.now())).toHaveLength(0);
    expect(m.motion.tagTurns()[0]!.showAt - told).toBeCloseTo(TAG_AFTER_MS, 3);
    m.run(3000);
    expect(m.frames.length).toBeLessThanOrEqual(2);
  });

  it("gives up the show before the facts on a machine that cannot keep up, until the next turn", () => {
    const m = map({ frameMs: 50 });
    m.tell(marks(ringOn("c0", "1")));
    m.run(1000);
    for (let i = 1; i < 4; i += 1) {
      m.tell(marks(ringOn(`c${i}`, `x${i}`)));
      m.run(1000);
    }
    expect(m.motion.stepsDropped).toBe(4);
    m.tell(marks(ringOn("c9", "last"), { changed: new Map([["c9", "itself"]]) }));
    m.run(500);
    expect(m.motion.wideningFrames(performance.now())).toHaveLength(0);
    expect(m.ring()).toMatchObject({ concept: "c9", px: 2 });
    expect(m.ink("c9").rim).toBe(1);
  });

  it("keeps two agents' rings apart", () => {
    const m = map();
    m.tell(marks([ringOn("c0", "1"), ringOn("c9", "2", { agentId: "b" })]));
    m.run(500);
    expect(m.ring("a")!.concept).toBe("c0");
    expect(m.ring("b")!.concept).toBe("c9");
  });
});
