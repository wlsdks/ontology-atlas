import { describe, expect, it } from "vitest";

import { serverGuides, serverInstructions, surfaceTools } from "../server-session/tool-surface";

/**
 * Where the construction rules arrive: the text an LLM reads is the text the server embeds
 * (`src-tauri/crates/mcp-server/surface/`). This file checks reach and the language boundary, not
 * wording: a sentence pinned here would fail on every rewrite and pass whether or not the rule works.
 */

const TOOLS = surfaceTools();
const GUIDES = serverGuides();

describe("construction spec text reaches the place the LLM reads", () => {
  it("connection_info serves the construction guide on demand", () => {
    // The shorter construction guide is read on demand instead of in `initialize`.
    const connection = TOOLS.find((tool) => tool.name === "connection_info")!;
    expect(connection.inputSchema.properties.guide?.enum ?? []).toContain("construction");
    expect(GUIDES.texts.construction.length).toBeGreaterThan(0);
    expect(GUIDES.topics).toContain("construction");
  });
});

describe("language boundary: the rule strings the model reads are English only", () => {
  // Tool definitions are left out on purpose: a trigger phrase and a `labels` example are written
  // in Korean there so a Korean request finds the tool.
  const readable = [
    ...Object.entries(GUIDES.texts).map(([topic, text]) => [`guide ${topic}`, text] as const),
    ["construction card", GUIDES.card] as const,
    ["instructions", serverInstructions()] as const,
  ];

  it("reads some text, so an empty list cannot pass", () => {
    expect(readable.length).toBeGreaterThanOrEqual(6);
  });

  it.each(readable)("%s contains no Hangul", (_name, text) => {
    expect(text).not.toMatch(/[가-힣]/);
  });
});
