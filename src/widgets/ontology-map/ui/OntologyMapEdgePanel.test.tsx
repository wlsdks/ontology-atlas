import { render, screen } from "@testing-library/react";
import type React from "react";
import { describe, expect, it, vi } from "vitest";
import { topologyMeaningEditorEdgeAddress } from "@/entities/knowledge-graph";
import type { AppAddress } from "@/shared/lib/navigation/app-address";
import { OntologyMapEdgePanel } from "./OntologyMapEdgePanel";

const EDIT_A_DEPENDS_ON_B = topologyMeaningEditorEdgeAddress("capability:a", "capability:b", "dependsOn");

// No router mounts here; the link is an anchor whose href names the address it opens.
vi.mock("@/shared/ui/routing/link", () => import("@/tests/helpers/address-link"));

const labels = {
  kicker: "Relation",
  declaredByLabel: "Declared by",
  editRelation: "Edit relation",
  close: "Close",
  openDoc: "Open doc",
};

function renderPanel(
  meaningEditAddress: AppAddress | null = EDIT_A_DEPENDS_ON_B,
  declaredBy: { slug: string; address: AppAddress } | null = null,
) {
  return render(
    <OntologyMapEdgePanel
      sentence="A depends on B"
      typeLabel="depends"
      fromId="a"
      toId="b"
      fromTitle="A"
      toTitle="B"
      why={null}
      declaredBy={declaredBy}
      updatedAtLabel={null}
      meaningEditAddress={meaningEditAddress}
      labels={labels}
      onSelectNode={() => {}}
      onClose={() => {}}
    />,
  );
}

describe("OntologyMapEdgePanel — focus contract (H3 P1)", () => {
  it("moves focus into the dialog on open so role=dialog + aria-label is announced", () => {
    renderPanel();
    const dialog = screen.getByTestId("map-edge-panel");
    expect(dialog).toHaveAttribute("role", "dialog");
    expect(document.activeElement).toBe(dialog);
  });

  it("returns focus to the trigger element when the popover closes (no focus lost to body)", () => {
    // A real page opens this popover from a canvas click; model that trigger
    // as a focused button. On unmount (Esc ladder → setSelectedEdge(null)),
    // focus must return to it, not fall to <body>.
    const trigger = document.createElement("button");
    trigger.setAttribute("data-testid", "edge-trigger");
    document.body.appendChild(trigger);
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    const { unmount } = renderPanel();
    // opening the dialog took focus away from the trigger…
    expect(document.activeElement).not.toBe(trigger);

    unmount();
    // …and closing it hands focus back — the P1 regression was body here.
    expect(document.activeElement).toBe(trigger);

    trigger.remove();
  });
});
