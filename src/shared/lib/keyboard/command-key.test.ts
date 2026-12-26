import { afterEach, describe, expect, it, vi } from "vitest";

import { commandKey, keyName } from "./command-key";

const MARKS = ["⌘", "⌥", "⇧", "K", "Esc"];

describe("the keys a hint names", () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([
    ["MacIntel", "⌘", MARKS],
    ["Win32", "Ctrl+", ["Ctrl", "Alt", "Shift", "K", "Esc"]],
    ["Linux x86_64", "Ctrl+", ["Ctrl", "Alt", "Shift", "K", "Esc"]],
  ])("are the ones on the keyboard of %s", (platform, command, names) => {
    vi.spyOn(navigator, "platform", "get").mockReturnValue(platform);
    expect(commandKey()).toBe(command);
    expect(MARKS.map(keyName)).toEqual(names);
  });
});
