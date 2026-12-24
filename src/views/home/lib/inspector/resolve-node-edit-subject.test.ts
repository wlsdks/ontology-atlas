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
  it("is false when freshness has not changed", () => {
    expect(
      hasNodeMtimeConflict({
        sourceSlug: "capabilities/foo",
        baselineFreshnessIso: "2026-07-24T00:00:00.000Z",
        currentFreshnessIso: "2026-07-24T00:00:00.000Z",
        baselineSelfEditAtMs: null,
        selfEditTimestamps: new Map(),
      }),
    ).toBe(false);
  });

  it("is true when freshness changed with no self-edit record explaining it", () => {
    expect(
      hasNodeMtimeConflict({
        sourceSlug: "capabilities/foo",
        baselineFreshnessIso: "2026-07-24T00:00:00.000Z",
        currentFreshnessIso: "2026-07-24T01:00:00.000Z",
        baselineSelfEditAtMs: null,
        selfEditTimestamps: new Map(),
      }),
    ).toBe(true);
  });

  it("is false when a same-session self-edit explains the change", () => {
    expect(
      hasNodeMtimeConflict({
        sourceSlug: "capabilities/foo",
        baselineFreshnessIso: "2026-07-24T00:00:00.000Z",
        currentFreshnessIso: "2026-07-24T01:00:00.000Z",
        baselineSelfEditAtMs: null,
        selfEditTimestamps: new Map([["capabilities/foo", 100]]),
      }),
    ).toBe(false);
  });

  it("is true when the self-edit record has not advanced since the baseline", () => {
    expect(
      hasNodeMtimeConflict({
        sourceSlug: "capabilities/foo",
        baselineFreshnessIso: "2026-07-24T00:00:00.000Z",
        currentFreshnessIso: "2026-07-24T01:00:00.000Z",
        baselineSelfEditAtMs: 100,
        selfEditTimestamps: new Map([["capabilities/foo", 100]]),
      }),
    ).toBe(true);
  });
});
