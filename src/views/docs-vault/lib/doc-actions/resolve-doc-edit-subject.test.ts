import { describe, expect, it } from "vitest";
import { NO_HEARTBEAT, heartbeatStatus } from "@/tests/helpers/agent-heartbeat";
import { hasDocMtimeConflict, resolveDocLastEditSubject } from "./resolve-doc-edit-subject";

describe("resolveDocLastEditSubject", () => {
  const doc = { slug: "capabilities/foo", path: "docs/ontology/capabilities/foo.md" };

  it("returns null when there is no heartbeat and no self-edit record", () => {
    expect(
      resolveDocLastEditSubject({
        doc,
        agentActivityStatus: NO_HEARTBEAT,
        selfEditTimestamps: new Map(),
      }),
    ).toBeNull();
  });

  it("returns agent when a fresh heartbeat's ontologySlug matches the doc slug", () => {
    const status = heartbeatStatus({
      updatedAt: "2026-07-24T12:00:00.000Z",
      concept: "capabilities/foo",
    });
    const result = resolveDocLastEditSubject({ doc, agentActivityStatus: status, selfEditTimestamps: new Map() });
    expect(result?.kind).toBe("agent");
    expect(result?.atMs).toBe(Date.parse("2026-07-24T12:00:00.000Z"));
  });

  it("returns agent via bare-slug suffix match (folder-prefixed vs bare)", () => {
    const status = heartbeatStatus({ updatedAt: "2026-07-24T12:00:00.000Z", concept: "foo" });
    const result = resolveDocLastEditSubject({ doc, agentActivityStatus: status, selfEditTimestamps: new Map() });
    expect(result?.kind).toBe("agent");
  });

  it("returns agent when focus.files includes the doc path", () => {
    const status = heartbeatStatus({
      updatedAt: "2026-07-24T12:00:00.000Z",
      files: ["docs/ontology/capabilities/foo.md"],
    });
    const result = resolveDocLastEditSubject({ doc, agentActivityStatus: status, selfEditTimestamps: new Map() });
    expect(result?.kind).toBe("agent");
  });

  it("ignores a heartbeat that does not name this doc", () => {
    const status = heartbeatStatus({
      updatedAt: "2026-07-24T12:00:00.000Z",
      concept: "capabilities/other",
    });
    expect(
      resolveDocLastEditSubject({ doc, agentActivityStatus: status, selfEditTimestamps: new Map() }),
    ).toBeNull();
  });

  it("ignores a stale heartbeat even if it names this doc", () => {
    const status = heartbeatStatus({ updatedAt: "2026-07-24T12:00:00.000Z", concept: "capabilities/foo" }, true);
    expect(
      resolveDocLastEditSubject({ doc, agentActivityStatus: status, selfEditTimestamps: new Map() }),
    ).toBeNull();
  });

  it("returns human when this session self-wrote this exact slug", () => {
    const selfEditTimestamps = new Map([["capabilities/foo", 500]]);
    const result = resolveDocLastEditSubject({
      doc,
      agentActivityStatus: NO_HEARTBEAT,
      selfEditTimestamps,
    });
    expect(result).toEqual({ kind: "human", atMs: 500 });
  });

  it("prefers whichever of agent/human is more recent", () => {
    const status = heartbeatStatus({
      updatedAt: new Date(1000).toISOString(),
      concept: "capabilities/foo",
    });
    const selfEditTimestamps = new Map([["capabilities/foo", 5000]]);
    const result = resolveDocLastEditSubject({ doc, agentActivityStatus: status, selfEditTimestamps });
    expect(result?.kind).toBe("human");
  });
});

describe("hasDocMtimeConflict", () => {
  const doc = { slug: "capabilities/foo", mtime: 2000 };

  it("is false when the change is explained by this session's own save", () => {
    expect(
      hasDocMtimeConflict({
        doc,
        baselineMtime: 1000,
        baselineCapturedAtMs: 50,
        selfEditTimestamps: new Map([["capabilities/foo", 100]]),
      }),
    ).toBe(false);
  });
});
