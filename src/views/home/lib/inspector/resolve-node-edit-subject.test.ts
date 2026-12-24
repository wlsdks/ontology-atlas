import { describe, expect, it } from "vitest";
import { NO_HEARTBEAT, heartbeatStatus } from "@/tests/helpers/agent-heartbeat";
import { hasNodeMtimeConflict, resolveNodeLastEditSubject } from "./resolve-node-edit-subject";

describe("resolveNodeLastEditSubject", () => {
  it("returns null with no heartbeat and no self-edit record", () => {
    expect(
      resolveNodeLastEditSubject({
        nodeId: "capability:foo",
        sourceSlug: "capabilities/foo",
        agentActivityStatus: NO_HEARTBEAT,
        agentFocusNodeId: null,
        selfEditTimestamps: new Map(),
      }),
    ).toBeNull();
  });

  it("returns agent when the fresh heartbeat's resolved focus node matches this node id", () => {
    const status = heartbeatStatus({ updatedAt: "2026-07-24T12:00:00.000Z" });
    const result = resolveNodeLastEditSubject({
      nodeId: "capability:foo",
      sourceSlug: "capabilities/foo",
      agentActivityStatus: status,
      agentFocusNodeId: "capability:foo",
      selfEditTimestamps: new Map(),
    });
    expect(result).toEqual({ kind: "agent", atMs: Date.parse("2026-07-24T12:00:00.000Z") });
  });

  it("ignores the heartbeat when the resolved focus node is a different node", () => {
    const status = heartbeatStatus({ updatedAt: "2026-07-24T12:00:00.000Z" });
    expect(
      resolveNodeLastEditSubject({
        nodeId: "capability:foo",
        sourceSlug: "capabilities/foo",
        agentActivityStatus: status,
        agentFocusNodeId: "capability:bar",
        selfEditTimestamps: new Map(),
      }),
    ).toBeNull();
  });

  it("returns human when the node's source slug has a self-edit record", () => {
    const result = resolveNodeLastEditSubject({
      nodeId: "capability:foo",
      sourceSlug: "capabilities/foo",
      agentActivityStatus: NO_HEARTBEAT,
      agentFocusNodeId: null,
      selfEditTimestamps: new Map([["capabilities/foo", 800]]),
    });
    expect(result).toEqual({ kind: "human", atMs: 800 });
  });
});

describe("hasNodeMtimeConflict", () => {
  it("is false when a same-session self-edit explains the change", () => {
    expect(
      hasNodeMtimeConflict({
        sourceSlug: "capabilities/foo",
        baselineFreshnessIso: "2026-07-24T00:00:00.000Z",
        currentFreshnessIso: "2026-07-24T01:00:00.000Z",
        selfEditTimestamps: new Map([["capabilities/foo", Date.parse("2026-07-24T01:00:00.020Z")]]),
      }),
    ).toBe(false);
  });

  it("is true for a change made after this session's own save, however recent that save is", () => {
    expect(
      hasNodeMtimeConflict({
        sourceSlug: "capabilities/foo",
        baselineFreshnessIso: "2026-07-24T00:00:00.000Z",
        currentFreshnessIso: "2026-07-24T01:00:00.000Z",
        selfEditTimestamps: new Map([["capabilities/foo", Date.parse("2026-07-24T00:59:59.000Z")]]),
      }),
    ).toBe(true);
  });

  it("is false for a version the app wrote itself, such as a Git act", () => {
    expect(
      hasNodeMtimeConflict({
        sourceSlug: "capabilities/foo",
        baselineFreshnessIso: "2026-07-24T00:00:00.000Z",
        currentFreshnessIso: "2026-07-24T01:00:00.000Z",
        selfEditTimestamps: new Map(),
        wroteInAppAt: (slug, atMs) => slug === "capabilities/foo" && atMs === Date.parse("2026-07-24T01:00:00.000Z"),
      }),
    ).toBe(false);
  });
});
