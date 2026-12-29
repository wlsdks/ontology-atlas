import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useVisitsPanel } from "./use-visits-panel";

function visits(selectedConcept: string | null = null) {
  const closeOtherLists = vi.fn();
  let props = { hasVisits: true, isAnotherListOpen: false, selectedConcept };
  const hook = renderHook((given: typeof props) => useVisitsPanel({ ...given, closeOtherLists }), { initialProps: props });
  return { closeOtherLists, isOpen: () => hook.result.current.isOpen, toggle: () => act(() => hook.result.current.toggle()), set: (next: Partial<typeof props>) => hook.rerender((props = { ...props, ...next })) };
}

describe("the list of visits' seat", () => {
  it("closes the list before it, and stays open while that one goes", () => {
    const panel = visits();
    panel.set({ isAnotherListOpen: true });
    panel.toggle();
    expect(panel.closeOtherLists).toHaveBeenCalledOnce();
    expect(panel.isOpen()).toBe(true);
    panel.set({ isAnotherListOpen: false });
    expect(panel.isOpen()).toBe(true);
    panel.set({ isAnotherListOpen: true });
    expect(panel.isOpen()).toBe(false);
  });

  it("stands over the concept that was open, and steps aside for another", () => {
    const panel = visits("cart");
    panel.toggle();
    expect(panel.isOpen()).toBe(true);
    panel.set({ selectedConcept: "pay" });
    expect(panel.isOpen()).toBe(false);
  });

  it("goes with the walk when another folder opens", () => {
    const panel = visits();
    panel.toggle();
    panel.set({ hasVisits: false });
    expect(panel.isOpen()).toBe(false);
  });
});
