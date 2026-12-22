import { act, fireEvent, render, screen } from "@testing-library/react";
import { waitFor } from "@/tests/helpers/wait-for";
import type React from "react";
import { describe, expect, it, vi } from "vitest";
import { docsVaultAddress } from "@/entities/docs-vault";
import type { DetailActionItem } from "./detail-panel/DetailActionMenu";
import { OntologyMapContextMenu } from "./OntologyMapContextMenu";

vi.mock("@/shared/ui/routing/link", () => import("@/tests/helpers/address-link"));

const item = (testId: string, act: Partial<DetailActionItem>): DetailActionItem => ({ testId, label: testId, icon: null, ...act });
const GROUPS: DetailActionItem[][] = [
  [item("document", { address: docsVaultAddress({ slug: "domains/views" }) })],
  [],
  [item("handoff", { onSelect: () => {} }), item("path", { onSelect: () => {} })],
];

const menu = (props: Partial<React.ComponentProps<typeof OntologyMapContextMenu>> = {}) => (
  <OntologyMapContextMenu open onExited={() => {}} position={{ x: 100, y: 200 }} groups={GROUPS} onClose={() => {}} ariaLabel="Actions for Views" {...props} />
);

describe("OntologyMapContextMenu", () => {
  it("names its node and takes focus on its first item, so the arrow keys are the menu's", async () => {
    render(menu());
    const shown = screen.getByTestId("map-context-menu");
    expect(shown).toHaveAttribute("aria-label", "Actions for Views");
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("document")));
  });

  it("takes focus on its first item as it opens from closed, and again when reopened in its exit window", () => {
    vi.useFakeTimers();
    try {
      const { rerender } = render(menu({ open: false }));
      // No frame and no timer runs: the commits that mount the menu move the focus.
      act(() => rerender(menu({ open: true })));
      const first = screen.getByTestId("document");
      expect(document.activeElement).toBe(first);
      act(() => rerender(menu({ open: false })));
      first.blur();
      act(() => rerender(menu({ open: true })));
      expect(document.activeElement).toBe(first);
    } finally {
      vi.useRealTimers();
    }
  });

  it("walks its items with ArrowUp/ArrowDown/Home/End, cyclically, past the line between groups", () => {
    render(menu());
    const walk = (key: string) => {
      fireEvent.keyDown(document.activeElement!, { key });
      return document.activeElement!.getAttribute("data-testid");
    };
    expect(["ArrowDown", "End", "ArrowDown", "ArrowUp", "Home"].map(walk)).toEqual(["handoff", "path", "document", "path", "document"]);
  });

  it("closes before it acts, so what the act opens keeps the keyboard", () => {
    const calls: string[] = [];
    render(menu({ groups: [[item("rename", { onSelect: () => calls.push("act") })]], onClose: () => calls.push("close") }));
    fireEvent.click(screen.getByTestId("rename"));
    expect(calls).toEqual(["close", "act"]);
  });

  it("closes when Tab leaves it", async () => {
    const onClose = vi.fn();
    render(menu({ onClose }));
    await waitFor(() => expect(document.activeElement?.getAttribute("role")).toBe("menuitem"));
    fireEvent.keyDown(document.activeElement!, { key: "Tab" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
