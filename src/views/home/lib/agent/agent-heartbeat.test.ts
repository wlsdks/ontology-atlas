import { describe, expect, it, vi } from "vitest";

import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";

import { openAppDisk } from "../../../../../tests/helpers/app-disk";

import {
  agentHeartbeatAgentName,
  buildAgentTurnHeartbeat,
  createVaultAgentHeartbeatStore,
} from "./agent-heartbeat";

vi.mock("@/shared/lib/failures/report-webview-error", () => ({ reportWebviewError: vi.fn() }));

/**
 * `created_by` accepts only a deliberately registered name; choosing the runtime is that
 * registration.
 */
describe("registers an in-app agent in the vault", () => {
  const at = new Date("2026-08-17T01:23:45.000Z");
  const activity = {
    state: "verifying" as const,
    summary: "관계 편집 흐름을 확인해줘",
    ontologySlug: "capabilities/reviewed-ontology-writing",
    toolName: "validate_vault",
  };

  it("carries the name and time unchanged", () => {
    const beat = buildAgentTurnHeartbeat({ agent: "codex-acp", at, activity });
    expect(beat.agent).toBe("codex-acp");
    expect(beat.updatedAt).toBe("2026-08-17T01:23:45.000Z");
  });

  it("names a press's analysis with an expiry, and nothing outside a press", () => {
    const pressed = buildAgentTurnHeartbeat({ agent: "codex-acp", at, activity, mapAnalysisId: "press-1764000000000-3" });
    expect(pressed.mapAnalysis).toEqual({ id: "press-1764000000000-3", until: "2026-08-17T01:38:45.000Z" });
    expect(buildAgentTurnHeartbeat({ agent: "codex-acp", at, activity })).not.toHaveProperty("mapAnalysis");
  });

  it("carries the goal and target the tool actually stated", () => {
    const beat = buildAgentTurnHeartbeat({ agent: "codex-acp", at, activity });
    expect(beat.focus.ontologySlug).toBe("capabilities/reviewed-ontology-writing");
    expect(beat.focus.summary).toBe("관계 편집 흐름을 확인해줘");
    expect(beat.focus.files).toEqual([]);
  });

  it("carries only observed tools as evidence and invents no plan", () => {
    const beat = buildAgentTurnHeartbeat({ agent: "codex-acp", at, activity });
    expect(beat.plan).toEqual([]);
    expect(beat.evidence).toEqual({ mcp: ["validate_vault"], source: [], codegraph: [], verification: [] });
  });

  it("records the current observed step as the status", () => {
    expect(buildAgentTurnHeartbeat({ agent: "codex-acp", at, activity }).state).toBe("verifying");
  });
});

describe("vault name for the agent", () => {
  it("uses the runner id as-is instead of inventing a naming scheme", () => {
    expect(agentHeartbeatAgentName("codex-acp")).toBe("codex-acp");
    expect(agentHeartbeatAgentName("claude-acp")).toBe("claude-acp");
  });

  it("trims surrounding whitespace", () => {
    expect(agentHeartbeatAgentName("  codex-acp  ")).toBe("codex-acp");
  });

  // `created_by` is permanent, so `agent:unknown` beats writing a broken value.
  it("does not register a malformed name, since unknown beats wrong", () => {
    for (const bad of ["", "   ", "a/b", "a b", "../x", "a\nb", "\u0000x", null, undefined, 7]) {
      expect(agentHeartbeatAgentName(bad), String(bad)).toBeNull();
    }
  });

  it("rejects an overly long name", () => {
    expect(agentHeartbeatAgentName("a".repeat(101))).toBeNull();
    expect(agentHeartbeatAgentName("a".repeat(100))).toBe("a".repeat(100));
  });
});

describe("heartbeat file write order", () => {
  it("a final clear does not overtake a slow write", async () => {
    const calls: string[] = [];
    let releaseWrite: () => void = () => {};
    const writeGate = new Promise<void>((resolve) => {
      releaseWrite = resolve;
    });
    const writable = {
      write: vi.fn(async () => {
        calls.push("write");
        await writeGate;
      }),
      close: vi.fn(async () => {
        calls.push("close");
      }),
    };
    const sidecar = {
      getFileHandle: vi.fn(async () => ({ createWritable: async () => writable })),
      removeEntry: vi.fn(async () => {
        calls.push("clear");
      }),
    };
    const root = {
      getDirectoryHandle: vi.fn(async () => sidecar),
    } as unknown as FileSystemDirectoryHandle;
    const store = createVaultAgentHeartbeatStore(root);
    const writing = store.write(
      buildAgentTurnHeartbeat({
        agent: "codex-acp",
        at: new Date("2026-08-17T01:23:45.000Z"),
        activity: { state: "planning", summary: "확인", ontologySlug: null, toolName: null },
      }),
    );
    await vi.waitFor(() => expect(writable.write).toHaveBeenCalledOnce());
    const clearing = store.clear();
    expect(sidecar.removeEntry).not.toHaveBeenCalled();
    releaseWrite();
    await Promise.all([writing, clearing]);
    expect(calls).toEqual(["write", "close", "clear"]);
  });

  it.each([
    ["the folder has no sidecar yet", { "note.md": "# Note" }],
    ["the sidecar holds no heartbeat", { ".ontology-atlas/connectors.json": "{}" }],
  ])("clears without an error when %s", async (_, files) => {
    const disk = openAppDisk(files);
    await createVaultAgentHeartbeatStore(disk.folder).clear();
    expect(reportWebviewError).not.toHaveBeenCalled();
    expect(disk.paths()).toEqual(Object.keys(files));
  });
});
