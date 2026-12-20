import { act, fireEvent, render, screen } from "@testing-library/react";
import { waitFor } from "@/tests/helpers/wait-for";
import type React from "react";
import { describe, expect, it, vi } from "vitest";
import { docsVaultAddress } from "@/entities/docs-vault";
import { topologyMeaningEditorNodeAddress } from "@/entities/knowledge-graph";
import type { AppAddress } from "@/shared/lib/navigation/app-address";
import { OntologyMapContextMenu } from "./OntologyMapContextMenu";

vi.mock("@/shared/ui/routing/link", () => import("@/tests/helpers/address-link"));

const labels = {
  actionDocument: "Document",
  actionMentionDocument: "Mentioned in",
  actionMentionDocumentTip: "No document of its own yet",
  actionEditRelations: "Edit relations",
  actionCopyHandoff: "Copy handoff",
  actionPath: "Path",
  openFullDetail: "Full detail →",
};

function renderMenu(overrides: {
  documentAddress?: AppAddress | null;
  mentionDocumentAddress?: AppAddress | null;
  onClose?: () => void;
  onCopyHandoff?: () => void;
  onSetPathSource?: () => void;
  onOpenFullDetail?: () => void;
} = {}) {
  render(
    <OntologyMapContextMenu
      open
      onExited={() => {}}
      position={{ x: 100, y: 200 }}
      documentAddress={overrides.documentAddress !== undefined ? overrides.documentAddress : docsVaultAddress({ slug: "domains/views" })}
      mentionDocumentAddress={overrides.mentionDocumentAddress ?? null}
      meaningEditAddress={topologyMeaningEditorNodeAddress("domain:views")}
      labels={labels}
      onCopyHandoff={overrides.onCopyHandoff ?? (() => {})}
      onSetPathSource={overrides.onSetPathSource ?? (() => {})}
      onOpenFullDetail={overrides.onOpenFullDetail ?? (() => {})}
      onClose={overrides.onClose ?? (() => {})}
      ariaLabel="Actions for Views"
    />,
  );
}

describe("OntologyMapContextMenu", () => {
  it("names its node and takes focus on its first item, so the arrow keys are the menu's", async () => {
    renderMenu();
    const menu = screen.getByTestId("map-context-menu");
    expect(menu).toHaveAttribute("aria-label", "Actions for Views");
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("map-context-menu-document")));
  });

  it("takes focus on its first item as it opens from closed, and again when reopened in its exit window", () => {
    vi.useFakeTimers();
    try {
      const menu = (open: boolean) => (
        <OntologyMapContextMenu
          open={open}
          onExited={() => {}}
          position={{ x: 100, y: 200 }}
          documentAddress={docsVaultAddress({ slug: "domains/views" })}
          meaningEditAddress={topologyMeaningEditorNodeAddress("domain:views")}
          labels={labels}
          onCopyHandoff={() => {}}
          onSetPathSource={() => {}}
          onOpenFullDetail={() => {}}
          onClose={() => {}}
          ariaLabel="Actions for Views"
        />
      );
      const { rerender } = render(menu(false));
      // No frame and no timer runs: the commits that mount the menu move the focus.
      act(() => rerender(menu(true)));
      const first = screen.getByTestId("map-context-menu-document");
      expect(document.activeElement).toBe(first);
      act(() => rerender(menu(false)));
      first.blur();
      act(() => rerender(menu(true)));
      expect(document.activeElement).toBe(first);
    } finally {
      vi.useRealTimers();
    }
  });

  it("walks its enabled items with ArrowUp/ArrowDown/Home/End, cyclically", async () => {
    renderMenu({ documentAddress: null });
    // The disabled document item is skipped: focus starts on the next one.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("map-context-menu-edit")));
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(screen.getByTestId("map-context-menu-handoff"));
    fireEvent.keyDown(document.activeElement!, { key: "End" });
    expect(document.activeElement).toBe(screen.getByTestId("map-context-menu-full-detail"));
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(screen.getByTestId("map-context-menu-edit"));
    fireEvent.keyDown(document.activeElement!, { key: "ArrowUp" });
    expect(document.activeElement).toBe(screen.getByTestId("map-context-menu-full-detail"));
    fireEvent.keyDown(document.activeElement!, { key: "Home" });
    expect(document.activeElement).toBe(screen.getByTestId("map-context-menu-edit"));
  });

  it("closes when Tab leaves it", async () => {
    const onClose = vi.fn();
    renderMenu({ onClose });
    await waitFor(() => expect(document.activeElement?.getAttribute("role")).toBe("menuitem"));
    fireEvent.keyDown(document.activeElement!, { key: "Tab" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
