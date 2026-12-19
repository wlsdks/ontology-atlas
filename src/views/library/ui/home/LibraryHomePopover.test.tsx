import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { useTranslations } from "use-intl";
import { LibraryHomePopover } from "./LibraryHomePopover";

let report: (() => void) | null = null;

beforeEach(() => {
  report = null;
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: () => void) { report = callback; }
    observe() {}
    disconnect() {}
  });
});
afterEach(() => vi.unstubAllGlobals());

const t = ((key: string) => key) as unknown as ReturnType<typeof useTranslations<"library">>;

describe("LibraryHomePopover placement", () => {
  it("places the panel again when its content changes its size, not on a frame", async () => {
    const door = document.createElement("button");
    document.body.append(door);
    let doorLeft = 100;
    door.getBoundingClientRect = () => ({ left: doorLeft, right: doorLeft + 40, bottom: 50, width: 40, height: 20 }) as DOMRect;
    render(
      <LibraryHomePopover open onClose={() => {}} anchorRef={{ current: door }} title="Sources" testId="sources-popover" align="start" t={t}>
        <p>body</p>
      </LibraryHomePopover>,
    );
    const wrapper = () => screen.getByTestId("sources-popover").parentElement!;
    expect(wrapper().style.left).toBe("100px");
    doorLeft = 140;
    await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
    expect(wrapper().style.left).toBe("100px");
    act(() => report?.());
    expect(wrapper().style.left).toBe("140px");
    door.remove();
  });
});
