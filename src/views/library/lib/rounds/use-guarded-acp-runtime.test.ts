import { describe, expect, it } from "vitest";

import { pickGuardedRuntime } from "./use-guarded-acp-runtime";

const runtime = (id: string, over: Record<string, unknown> = {}) => ({ id, label: id.toUpperCase(), state: "ready", verified: true, isolated: true, ...over });

describe("pickGuardedRuntime", () => {
  it("takes the first runtime that is ready, verified and guarded", () => {
    const detected = [
      runtime("a", { state: "login-unknown" }),
      runtime("b", { verified: false }),
      runtime("c", { isolated: false }),
      runtime("d"),
      runtime("e"),
    ] as never;
    expect(pickGuardedRuntime(detected, "automatic")).toEqual({ id: "d", label: "D" });
  });

  it("takes the automations default when it is ready, verified and guarded", () => {
    expect(pickGuardedRuntime([runtime("d"), runtime("e")] as never, "e")).toEqual({ id: "e", label: "E" });
  });

  it("falls back to the first qualifying runtime when the default is not ready or not guarded", () => {
    expect(pickGuardedRuntime([runtime("d"), runtime("e", { state: "login-needed" })] as never, "e")).toEqual({ id: "d", label: "D" });
    expect(pickGuardedRuntime([runtime("d"), runtime("e", { isolated: false })] as never, "e")).toEqual({ id: "d", label: "D" });
    expect(pickGuardedRuntime([runtime("d")] as never, "absent")).toEqual({ id: "d", label: "D" });
  });

  it("picks nothing when no runtime qualifies or the scan found none", () => {
    expect(pickGuardedRuntime([runtime("a", { state: "missing" })] as never, "automatic")).toBeNull();
    expect(pickGuardedRuntime(null as never, "automatic")).toBeNull();
  });
});
