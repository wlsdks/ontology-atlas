import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { announceAgentRuntimesChanged } from "@/shared/lib/agent-chat/runtimes-changed";

import { useGuardedAgentRuntime } from "./use-guarded-agent-runtime";

const detection = vi.hoisted(() => ({ state: "login-needed" }));
vi.mock("@/shared/lib/agent-chat/agent-runtimes", async (original) => ({
  ...await original<typeof import("@/shared/lib/agent-chat/agent-runtimes")>(),
  detectAgentRuntimes: async () => [
    { id: "claude-acp", label: "Claude Agent", state: detection.state, chattedBefore: true, verified: true },
  ],
}));

/** A planned run that came before the sign-in ends for want of an agent; the next one must find it. */
it("finds a Claude that signed in after the scan, with no restart", async () => {
  const { result } = renderHook(() => useGuardedAgentRuntime("/vault"));
  await act(async () => undefined);
  expect(result.current).toEqual({ status: "none" });
  detection.state = "ready";
  await act(async () => announceAgentRuntimesChanged("claude-acp"));
  expect(result.current).toMatchObject({ status: "ready", runtime: { id: "claude-acp" } });
});
