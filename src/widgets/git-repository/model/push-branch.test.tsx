import { renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { clearArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory-store";

import { pushBranch, useIsRemoteAhead } from "./push-branch";

const push = vi.hoisted(() => vi.fn<(...asked: unknown[]) => Promise<unknown>>());
vi.mock("@/shared/lib/git/tauri-git", () => ({ gitPushOnly: push }));

const sent = { branch: "main", head: "abc", upstream: "origin/main", isFirst: false };
const refusedFor = (message: string) => ({ pushed: false, upstreamSet: false, message, guidance: null });
const isAhead = (branch: string, headHash: string, folder = "/repo") => renderHook(() => useIsRemoteAhead(folder, { branch, headHash, ahead: 1 })).result.current;

afterEach(() => {
  push.mockReset();
  clearArrivalMemory();
});

it("asks for a pull only while the refused commit is the last one of its branch", async () => {
  expect(isAhead("main", "abc")).toBe(false);
  push.mockResolvedValueOnce(refusedFor("push-non-fast-forward"));
  await pushBranch("/repo", sent);
  expect(isAhead("main", "abc")).toBe(true);
  expect(isAhead("main", "the merge on top")).toBe(false);
  // Made in a terminal from that same commit: its own remote refused nothing.
  expect(isAhead("release", "abc")).toBe(false);
  expect(isAhead("main", "abc", "/other")).toBe(false);
});

it("asks for none after another refusal", async () => {
  push.mockResolvedValueOnce(refusedFor("push-no-upstream"));
  await pushBranch("/repo", sent);
  expect(isAhead("main", "abc")).toBe(false);
});
