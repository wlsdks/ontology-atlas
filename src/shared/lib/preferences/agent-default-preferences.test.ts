import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import {
  AGENT_DEFAULTS_KEY,
  AUTOMATIC,
  DEFAULT_AGENT_DEFAULTS,
  preferredConversationModel,
  preferredConversationRuntime,
  readAgentDefaults,
  resetAgentDefaults,
  usableDefault,
  useAgentDefaults,
  writeAutomationsRuntimeDefault,
  writeConversationModelDefault,
  writeConversationRuntimeDefault,
} from "./agent-default-preferences";

const CLAUDE = { id: "claude-acp" };
const CODEX = { id: "codex-acp" };

beforeEach(() => {
  window.localStorage.clear();
});

describe("the app-wide agent defaults", () => {
  it("reads automatic everywhere when nothing is stored, as the app behaved before", () => {
    expect(readAgentDefaults()).toEqual({
      conversation: { runtime: AUTOMATIC, model: AUTOMATIC },
      automations: { runtime: AUTOMATIC },
    });
  });

  it("stores each choice under one key and reads it back", () => {
    writeConversationRuntimeDefault("codex-acp");
    writeConversationModelDefault("gpt-large");
    writeAutomationsRuntimeDefault("claude-acp");
    expect(readAgentDefaults()).toEqual({
      conversation: { runtime: "codex-acp", model: "gpt-large" },
      automations: { runtime: "claude-acp" },
    });
    expect(JSON.parse(window.localStorage.getItem(AGENT_DEFAULTS_KEY) ?? "null")).toEqual(readAgentDefaults());
  });

  it("drops the model when the conversation tool changes, since a model belongs to one tool", () => {
    writeConversationRuntimeDefault("codex-acp");
    writeConversationModelDefault("gpt-large");
    writeConversationRuntimeDefault("claude-acp");
    expect(readAgentDefaults().conversation).toEqual({ runtime: "claude-acp", model: AUTOMATIC });
  });

  it("resets to automatic and leaves the key empty", () => {
    writeConversationRuntimeDefault("codex-acp");
    writeAutomationsRuntimeDefault("codex-acp");
    resetAgentDefaults();
    expect(readAgentDefaults()).toEqual(DEFAULT_AGENT_DEFAULTS);
    expect(window.localStorage.getItem(AGENT_DEFAULTS_KEY)).toBeNull();
  });

  it("reads a corrupt or partial value as automatic where it cannot be read", () => {
    for (const raw of ["{not json", "[]", "7", '{"conversation":"x"}', '{"conversation":{"runtime":""}}']) {
      window.localStorage.setItem(AGENT_DEFAULTS_KEY, raw);
      expect(readAgentDefaults()).toEqual(DEFAULT_AGENT_DEFAULTS);
    }
    window.localStorage.setItem(AGENT_DEFAULTS_KEY, '{"conversation":{"model":"stray"},"automations":{"runtime":"codex-acp"}}');
    expect(readAgentDefaults()).toEqual({
      conversation: { runtime: AUTOMATIC, model: AUTOMATIC },
      automations: { runtime: "codex-acp" },
    });
  });

  it("updates a mounted reader when a choice is written", () => {
    const hook = renderHook(() => useAgentDefaults());
    expect(hook.result.current.conversation.runtime).toBe(AUTOMATIC);
    act(() => writeConversationRuntimeDefault("codex-acp"));
    expect(hook.result.current.conversation.runtime).toBe("codex-acp");
  });
});

describe("which conversation tool a folder opens on", () => {
  it("prefers the folder's own last choice over the app default", () => {
    expect(preferredConversationRuntime("claude-acp", "codex-acp", [CLAUDE, CODEX])).toBe("claude-acp");
  });

  it("uses the app default when the folder has no choice of its own", () => {
    expect(preferredConversationRuntime(null, "codex-acp", [CLAUDE, CODEX])).toBe("codex-acp");
  });

  it("uses the app default when the folder's choice is not usable here", () => {
    expect(preferredConversationRuntime("gemini-acp", "codex-acp", [CLAUDE, CODEX])).toBe("codex-acp");
  });

  it("leaves the first-usable fallback to the caller for automatic or a default not ready here", () => {
    expect(preferredConversationRuntime(null, AUTOMATIC, [CLAUDE, CODEX])).toBeNull();
    expect(preferredConversationRuntime(null, "codex-acp", [CLAUDE])).toBeNull();
    expect(usableDefault("codex-acp", [CLAUDE])).toBeNull();
    expect(usableDefault("codex-acp", [CLAUDE, CODEX])).toBe("codex-acp");
  });
});

describe("which model a new conversation asks for", () => {
  const defaults = { runtime: "codex-acp", model: "gpt-large" };

  it("prefers the folder's kept model, then the default for the same tool", () => {
    expect(preferredConversationModel("gpt-small", "codex-acp", defaults)).toBe("gpt-small");
    expect(preferredConversationModel(null, "codex-acp", defaults)).toBe("gpt-large");
  });

  it("asks for nothing on another tool or with an automatic model", () => {
    expect(preferredConversationModel(null, "claude-acp", defaults)).toBeNull();
    expect(preferredConversationModel(null, "codex-acp", { runtime: "codex-acp", model: AUTOMATIC })).toBeNull();
  });
});
