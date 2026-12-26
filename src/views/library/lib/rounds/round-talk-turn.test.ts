import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { did } from "@/shared/lib/agent-chat/talk/talk.fixture";
import { standinTalk } from "@/tests/helpers/standin-talk";
import { wireTo } from "@/tests/helpers/talk-through-standin";

import { PASS_TIMEOUT_MS } from "./headless-turn";
import { runRoundTalkTurn } from "./round-talk-turn";

let talk = standinTalk();
vi.mock("@/features/acp-session/model/talk/page-talk-wire", () => ({ pageTalkWire: wireTo(() => talk.wire) }));
beforeEach(() => {
  vi.useFakeTimers();
  talk = standinTalk();
});
afterEach(() => vi.useRealTimers());

async function begun() {
  let stop = () => {};
  const aborted = new Promise<void>((resolve) => { stop = resolve; });
  const over = runRoundTalkTurn({ folder: "/vault", kind: "service", brief: "Read the tracker", locale: "en", servers: [], aborted, onWritten: () => {}, onRead: () => {} });
  await vi.advanceTimersByTimeAsync(0);
  talk.begin("Read the tracker", "at-the-start");
  return { over, stop };
}

it("names a tool that was refused, and says why a pass ended that took too long", async () => {
  const { over } = await begun();
  talk.add("a", did({ tool: "mcp__tracker__delete_issue", does: "other" }, "refused"));
  await vi.advanceTimersByTimeAsync(PASS_TIMEOUT_MS);
  expect(await over).toMatchObject({ failed: true, error: "round-over-time", refused: ["mcp__tracker__delete_issue"] });
  expect(talk.did.ended).toEqual(["terminal-1"]);
});

it("tells no failure of a pass that the person stopped", async () => {
  const { over, stop } = await begun();
  stop();
  await vi.advanceTimersByTimeAsync(0);
  expect(await over).toMatchObject({ failed: true, error: null });
});
