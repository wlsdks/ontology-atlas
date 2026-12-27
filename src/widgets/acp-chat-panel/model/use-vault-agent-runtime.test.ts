import { describe, expect, it } from "vitest";
import { resolveVaultAgentRoute, scannedRuntimeId, selectVaultAgentRuntimes } from "./use-vault-agent-runtime";

const runtime = { id: "claude", label: "Claude" };

describe("selectVaultAgentRuntimes", () => {
  it("keeps only ready, verified programs that have a talk", () => {
    const picked = selectVaultAgentRuntimes([
      { id: "claude-acp", label: "Claude", state: "ready", verified: true, isolated: true },
      { id: "codex-acp", label: "Codex", state: "ready", verified: false, isolated: true },
      { id: "gemini", label: "Gemini", state: "ready", verified: true, isolated: true },
    ] as never);
    expect(picked.map((item) => item.id)).toEqual(["claude-acp"]);
  });

  it("keeps a signed-out agent used before, after every signed-in one", () => {
    const tool = (id: string, state: string, chattedBefore: boolean) => ({ id, label: id, state, chattedBefore, verified: true, isolated: true });
    const picked = selectVaultAgentRuntimes([
      tool("claude-acp", "login-needed", true),
      tool("codex-acp", "ready", false),
      tool("gemini", "login-needed", false),
    ] as never);
    expect(picked.map((item) => item.id)).toEqual(["codex-acp", "claude-acp"]);
  });

  it("returns nothing for an absent list", () => {
    expect(selectVaultAgentRuntimes(null)).toEqual([]);
  });
});

describe("resolveVaultAgentRoute", () => {
  const ready = {
    runtimeCheckComplete: true,
    serverCheckComplete: true,
    runtime,
    vaultRoot: "/vault",
    serverReady: true,
  };

  it("is checking until both the runtime and the server have answered", () => {
    expect(resolveVaultAgentRoute({ ...ready, runtimeCheckComplete: false })).toBe("checking");
    expect(resolveVaultAgentRoute({ ...ready, serverCheckComplete: false })).toBe("checking");
  });

  it("opens the agent only with a runtime, a native folder path and a launchable server", () => {
    expect(resolveVaultAgentRoute(ready)).toBe("agent");
    expect(resolveVaultAgentRoute({ ...ready, runtime: null })).toBe("unavailable");
    expect(resolveVaultAgentRoute({ ...ready, vaultRoot: null })).toBe("unavailable");
    expect(resolveVaultAgentRoute({ ...ready, serverReady: false })).toBe("unavailable");
  });
});

describe("scannedRuntimeId", () => {
  const claude = { id: "claude-acp" };
  const codex = { id: "codex-acp" };

  it("keeps the tool a dock already holds while it stays usable", () => {
    expect(scannedRuntimeId([claude, codex], "claude-acp", "codex-acp")).toBe("claude-acp");
  });

  it("takes the app default before the first usable tool", () => {
    expect(scannedRuntimeId([claude, codex], null, "codex-acp")).toBe("codex-acp");
    expect(scannedRuntimeId([claude, codex], "gone-acp", "codex-acp")).toBe("codex-acp");
  });

  it("takes the first usable tool when the default is automatic or not ready", () => {
    expect(scannedRuntimeId([claude, codex], null, "automatic")).toBe("claude-acp");
    expect(scannedRuntimeId([claude], null, "codex-acp")).toBe("claude-acp");
    expect(scannedRuntimeId([], null, "codex-acp")).toBeNull();
  });
});
