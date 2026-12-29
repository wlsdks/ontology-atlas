import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { isGlobalSearchHotkey, useGlobalSearchHotkey } from "./use-global-search-hotkey";

function press(init: KeyboardEventInit) {
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  window.dispatchEvent(event);
  return event;
}

/**
 * Cmd+K and Shift+Cmd+K open one search; the handler must accept `K` with Shift and a Korean-input
 * jamo.
 */
describe("useGlobalSearchHotkey", () => {
  it("opens on ⌘K", () => {
    const setOpen = vi.fn();
    renderHook(() => useGlobalSearchHotkey(false, setOpen));
    const event = press({ key: "k", code: "KeyK", metaKey: true });
    expect(setOpen).toHaveBeenCalledWith(true);
    expect(event.defaultPrevented).toBe(true);
  });

  it("opens the same search on ⇧⌘K", () => {
    const setOpen = vi.fn();
    renderHook(() => useGlobalSearchHotkey(false, setOpen));
    press({ key: "K", code: "KeyK", metaKey: true, shiftKey: true });
    expect(setOpen).toHaveBeenCalledWith(true);
  });

  it("opens under a Korean input source, where the key reads as a jamo", () => {
    const setOpen = vi.fn();
    renderHook(() => useGlobalSearchHotkey(false, setOpen));
    press({ key: "ㅏ", code: "KeyK", ctrlKey: true });
    expect(setOpen).toHaveBeenCalledWith(true);
  });

  it("leaves a plain K, and ⌥⌘K, alone", () => {
    expect(isGlobalSearchHotkey({ key: "k", code: "KeyK", metaKey: false, ctrlKey: false, altKey: false })).toBe(false);
    expect(isGlobalSearchHotkey({ key: "˚", code: "KeyK", metaKey: true, ctrlKey: false, altKey: true })).toBe(false);
  });

  it("does not open from inside a field, but closes from inside one", () => {
    const setOpen = vi.fn();
    const input = document.createElement("input");
    document.body.appendChild(input);
    const closed = renderHook(() => useGlobalSearchHotkey(false, setOpen));
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "k", code: "KeyK", metaKey: true, bubbles: true }));
    expect(setOpen).not.toHaveBeenCalled();
    closed.unmount();

    renderHook(() => useGlobalSearchHotkey(true, setOpen));
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "k", code: "KeyK", metaKey: true, bubbles: true }));
    expect(setOpen).toHaveBeenCalledWith(false);
    input.remove();
  });

  it("does not open behind a modal that stands", () => {
    const setOpen = vi.fn();
    const modal = document.createElement("div");
    modal.setAttribute("aria-modal", "true");
    modal.getClientRects = () => [new DOMRect(0, 0, 400, 300)] as unknown as DOMRectList;
    document.body.appendChild(modal);
    renderHook(() => useGlobalSearchHotkey(false, setOpen));
    press({ key: "k", code: "KeyK", metaKey: true });
    expect(setOpen).not.toHaveBeenCalled();
    modal.remove();
    press({ key: "k", code: "KeyK", metaKey: true });
    expect(setOpen).toHaveBeenCalledWith(true);
  });

  it("is inert while disabled", () => {
    const setOpen = vi.fn();
    renderHook(() => useGlobalSearchHotkey(false, setOpen, { disabled: true }));
    press({ key: "k", code: "KeyK", metaKey: true });
    expect(setOpen).not.toHaveBeenCalled();
  });
});
