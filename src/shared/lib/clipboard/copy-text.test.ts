import { afterEach, describe, expect, it, vi } from "vitest";
import { copyText } from "./copy-text";

/** Stands in for the browser's own copy, which takes what is selected: records that text. */
function recordCopies(): [string, string][] {
  const copied: [string, string][] = [];
  Object.defineProperty(document, "execCommand", {
    value: (command: string) => {
      const field = document.querySelector("textarea")!;
      copied.push([command, field.value.slice(field.selectionStart, field.selectionEnd)]);
      return true;
    },
    configurable: true,
  });
  return copied;
}

describe("copyText", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("uses the clipboard API when available", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(globalThis, "navigator", {
      value: { clipboard: { writeText } },
      configurable: true,
    });

    await expect(copyText("hello")).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith("hello");
  });

  it("falls back to execCommand when the clipboard API is unavailable", async () => {
    Object.defineProperty(globalThis, "navigator", {
      value: {},
      configurable: true,
    });

    const copied = recordCopies();

    await expect(copyText("fallback")).resolves.toBe(true);
    expect(copied).toEqual([["copy", "fallback"]]);
    expect(document.querySelector("textarea")).toBeNull();
  });

  it("falls back to execCommand when the clipboard API rejects", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    Object.defineProperty(globalThis, "navigator", {
      value: { clipboard: { writeText } },
      configurable: true,
    });

    const copied = recordCopies();

    await expect(copyText("fallback after reject")).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith("fallback after reject");
    expect(copied).toEqual([["copy", "fallback after reject"]]);
  });
});
