import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NO_AGENT_MARKS, type AgentRing } from "../../model/ambient/agent-marks/agent-marks";
import { AgentMotion, TAG_AFTER_MS, TAG_KEPT_MS } from "./agent-motion";
import { AgentTags, type AgentTagWords } from "./AgentTags";

const words: AgentTagWords = { verb: (verb, count) => (count > 1 ? `${verb} ${count}` : verb), waiting: "waiting", notShown: "not shown", show: (name) => `Show ${name}` };
const nameOf = (id: string) => `Name of ${id}`;
const free = { minX: 0, minY: 0, maxX: 800, maxY: 600 };
const ringOn = (concept: string, callId: string, more: Partial<AgentRing> = {}): AgentRing =>
  ({ agentId: "a", agentName: null, concept, state: "open", callId, verb: "reading", file: null, count: 1, ...more });

function stage(spot: { x: number; y: number; drawn: boolean }) {
  const motion = new AgentMotion(() => {});
  const canvasRef = { current: document.createElement("canvas") };
  canvasRef.current.tabIndex = 0;
  document.body.append(canvasRef.current);
  const onShow = vi.fn();
  const at = { ...spot, r: 10 };
  const paint = () => act(() => {
    motion.step({ now: performance.now(), reducedMotion: false, homeOf: () => ({ x: 0, y: 0 }), screenOf: () => null, free, chrome: [] });
    motion.spots.clear();
    for (const { agentId } of motion.tagTurns()) motion.spots.set(agentId, at);
    motion.endFrame();
  });
  motion.rest(NO_AGENT_MARKS);
  paint();
  render(<AgentTags motion={motion} words={words} nameOf={nameOf} onShow={onShow} canvasRef={canvasRef} />);
  return {
    motion, at, paint, onShow, canvas: canvasRef.current,
    tell: (...rings: AgentRing[]) => { motion.tell({ ...NO_AGENT_MARKS, rings }, performance.now()); paint(); },
    wait: (ms: number) => { act(() => void vi.advanceTimersByTime(ms)); paint(); act(() => void vi.advanceTimersByTime(0)); },
  };
}
const tag = () => document.querySelector("[data-agent-tag][data-state=open]");

beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "performance", "Date"] }));
afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe("the words beside an agent's ring", () => {
  it("come no sooner than a call can be read, and stay long enough to be", () => {
    const s = stage({ x: 400, y: 300, drawn: true });
    s.tell(ringOn("c", "1", { file: "scene.ts" }));
    s.wait(TAG_AFTER_MS - 50);
    expect(tag()).toBeNull();
    s.wait(100);
    expect(tag()!.textContent).toBe("Name of creadingscene.ts");
    s.tell(ringOn("c", "1", { state: "finished", file: "scene.ts" }));
    expect(tag()).not.toBeNull();
    s.wait(TAG_KEPT_MS);
    expect(tag()).toBeNull();
    s.wait(200);
    expect(document.querySelector("[data-agent-tag]")).toBeNull();
  });

  it("come at once for a request that waits, and are not read out twice", () => {
    const s = stage({ x: 400, y: 300, drawn: true });
    s.tell(ringOn("c", "1", { state: "waiting" }));
    s.wait(10);
    expect(tag()!.textContent).toContain("waiting");
    expect(tag()!.getAttribute("aria-hidden")).toBe("true");
  });

  it("stand at the edge as a button for a concept out of view, and bring it into view", () => {
    const s = stage({ x: 2000, y: 300, drawn: true });
    s.tell(ringOn("c", "1", { file: "scene.ts" }));
    s.wait(300);
    const button = screen.getByRole("button", { name: "Show Name of c" });
    expect(button.textContent).toBe("Name of creading");
    expect(document.activeElement).not.toBe(button);
    fireEvent.click(button);
    expect(s.onShow).toHaveBeenCalledWith("c");
    button.focus();
    s.at.x = 400;
    s.paint();
    expect(screen.queryByRole("button")).toBeNull();
    expect(document.activeElement).toBe(s.canvas);
  });

  it("give only the count for a read of many, since the ring does not stand for one of them", () => {
    const s = stage({ x: 400, y: 300, drawn: true });
    s.tell(ringOn("c", "1", { count: 30 }));
    s.wait(300);
    expect(tag()!.textContent).toBe("reading 30");
  });

  it("say so where the map draws no mark for the concept", () => {
    const s = stage({ x: 0, y: 0, drawn: false });
    s.tell(ringOn("c", "1"));
    s.wait(300);
    expect(tag()!.textContent).toBe("Name of creadingnot shown");
  });

  it("name both agents once where two stand on one concept", () => {
    const s = stage({ x: 400, y: 300, drawn: true });
    s.tell(ringOn("c", "1", { agentName: "One" }), ringOn("c", "2", { agentId: "b", agentName: "Two" }));
    s.wait(300);
    expect(document.querySelectorAll("[data-agent-tag]")).toHaveLength(1);
    expect(tag()!.textContent).toContain("One, Two");
  });
});
