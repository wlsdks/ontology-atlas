import { afterEach, expect, it } from "vitest";

import { clearArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory-store";

import { changeNextCommit } from "./next-commit";
import { asOwnAct, isOwnActRunning } from "./own-acts";

afterEach(() => clearArrivalMemory());

it("knows an act of its own until the last one ended, also one that failed, in that folder alone", async () => {
  let end = () => {};
  const pull = asOwnAct("/repo", () => new Promise<void>((resolve) => (end = resolve)));
  const discard = asOwnAct("/repo", () => Promise.reject(new Error("no")));
  await expect(discard).rejects.toThrow("no");
  expect([isOwnActRunning("/repo"), isOwnActRunning("/other")]).toEqual([true, false]);
  end();
  await pull;
  expect(isOwnActRunning("/repo")).toBe(false);
});

it("counts a commit until what it came to is on the screen", () => {
  changeNextCommit("/repo", { run: { step: "commit", of: "commit", runsHooks: true, leftOut: [], sinceMs: 0, shownSinceMs: 0, outcome: { kind: "failed", error: "no" } } });
  expect(isOwnActRunning("/repo")).toBe(true);
  changeNextCommit("/repo", { run: null });
  expect(isOwnActRunning("/repo")).toBe(false);
});
