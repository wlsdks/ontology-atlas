import { describe, expect, it } from "vitest";

import en from "../../../../../messages/en.json";
import ja from "../../../../../messages/ja.json";
import ko from "../../../../../messages/ko.json";
import zh from "../../../../../messages/zh.json";

/**
 * The map canvas is a picture, so its accessible name (`TopologyMapRenderer` passes
 * `canvas.ariaLabel`) is the only thing a screen reader hears on focus. It must first say what
 * works there, walking with the arrow keys, before it points at the Concepts panel.
 */
describe("the map canvas label", () => {
  it.each([
    ["en", en, /arrow keys/],
    ["ko", ko, /방향키/],
    ["ja", ja, /矢印キー/],
    ["zh", zh, /方向键/],
  ] as const)("in %s names arrow-key walking in its first sentence", (_locale, messages, arrows) => {
    const label = messages.topology.canvas.ariaLabel;
    const firstSentence = label.split(/[.。]/)[0]!;
    expect(firstSentence).toMatch(arrows);
  });
});
