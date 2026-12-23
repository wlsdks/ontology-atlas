import { act, render, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { describe, expect, it } from "vitest";

import { agentMarksOf, publishAgentMarks, type AgentMarks } from "@/widgets/ontology-map";
import messages from "@/messages/ko.json";
import { AgentWorkAnnouncer } from "./AgentWorkAnnouncer";

const nodes = ["a", "b", "c", "d", "e"].map((id) => ({ id, title: `개념 ${id}` }));
let folders = 0;

const NO_AGENT_MARKS = agentMarksOf([], new Map());

function hear(chatOpen: boolean, before: AgentMarks = NO_AGENT_MARKS) {
  const folder = `/folder-${(folders += 1)}`;
  publishAgentMarks(folder, before, 0);
  render(<IntlProvider locale="ko" messages={messages} timeZone="UTC"><AgentWorkAnnouncer folder={folder} nodes={nodes} chatOpen={chatOpen} /></IntlProvider>);
  return { tell: (marks: AgentMarks) => act(() => publishAgentMarks(folder, marks, 1)), heard: () => screen.getByRole("status").textContent };
}
const turn = (phase: "running" | "ended", changed: string[], turnId = "t"): AgentMarks => ({
  ...NO_AGENT_MARKS, read: new Map([["a", "newest"]]), changed: new Map(changed.map((id) => [id, "itself"])), runs: [{ agentId: "x", agentName: "X", turnId, phase, changed, mapped: 1 }],
});
const waitingOn = (concept: string, callId = "1"): AgentMarks => ({
  ...turn("running", []), rings: [{ agentId: "x", agentName: null, concept, state: "waiting", callId, verb: "editing", file: null, count: 1 }],
});

describe("the agents' work, heard", () => {
  it("says nothing while a turn reads, and what it changed once as it ends", () => {
    const { tell, heard } = hear(true);
    tell(turn("running", ["a"]));
    expect(heard()).toBe("");
    tell(turn("ended", ["a", "b", "c", "d", "e"]));
    expect(heard()).toBe("지도에서 5곳 바뀜: 개념 a, 개념 b, 개념 c 외 2곳");
  });

  it("says nothing of a turn that changed nothing, or that ended before the person came", () => {
    const { tell, heard } = hear(true);
    tell(turn("ended", []));
    expect(heard()).toBe("");
  });

  it("does not repeat a turn that ended before the person came", () => {
    expect(hear(true, turn("ended", ["a"])).heard()).toBe("");
  });

  it("says that a request waits only while the chat that would say so is closed", () => {
    const { tell, heard } = hear(false);
    tell(waitingOn("b"));
    expect(heard()).toBe("승인 대기 중: 개념 b");
  });

  it("leaves a waiting request to the chat while it is open", () => {
    const { tell, heard } = hear(true);
    tell(waitingOn("b"));
    expect(heard()).toBe("");
  });
});
