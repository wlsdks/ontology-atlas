import { describe, expect, it } from "vitest";

import { pickGuardedRuntime } from "./use-guarded-agent-runtime";

const runtime = (id: string, state = "ready") => ({ id, label: id.toUpperCase(), state });

describe("pickGuardedRuntime", () => {
  it("takes Claude Code where it is signed in, wherever it stands in the list", () => {
    expect(pickGuardedRuntime([runtime("codex-acp"), runtime("claude-acp")] as never)).toEqual({ id: "claude-acp", label: "CLAUDE-ACP" });
  });

  it("picks nothing where only Codex is signed in, where Claude Code is not, or where the scan found none", () => {
    expect(pickGuardedRuntime([runtime("codex-acp")] as never)).toBeNull();
    expect(pickGuardedRuntime([runtime("codex-acp"), runtime("claude-acp", "login-needed")] as never)).toBeNull();
    expect(pickGuardedRuntime(null as never)).toBeNull();
  });
});
