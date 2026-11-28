import { fireEvent, render, screen } from "@testing-library/react";
import type React from "react";
import { describe, expect, it, vi } from "vitest";
import { docsVaultAddress } from "@/entities/docs-vault";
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

describe("OntologyMapEdgePanel — the two end nodes wear their kind", () => {
  it("each endpoint row carries the kind glyph before the name, like the node panel's rows", () => {
    renderPanel();
    const rows = [screen.getByRole("button", { name: /^A$/ }), screen.getByRole("button", { name: /^B$/ })];
    for (const row of rows) {
      expect(row.querySelector("svg"), `the row ${row.textContent} has no kind glyph`).not.toBeNull();
      expect(row.querySelector("svg")!.compareDocumentPosition(row.querySelector("span")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });
});

describe("OntologyMapEdgePanel: workshop edit deep link", () => {
  it("renders the '고치기' action pointing at the deep-link when editable", () => {
    renderPanel(EDIT_A_DEPENDS_ON_B);
    const edit = screen.getByTestId("map-edge-edit");
    expect(edit).toHaveTextContent("Edit relation");
    expect(edit).toHaveAttribute(
      "href",
      "/topology/?p=capability%3Aa&workbench=edit&edit=dependsOn%3Acapability%3Ab",
    );
  });

  it("uses the contextual editor callback instead of leaving the map", () => {
    const onEditRelation = vi.fn();
    render(
      <OntologyMapEdgePanel
        sentence="A depends on B"
        typeLabel="depends"
        fromId="a"
        toId="b"
        fromTitle="A"
        toTitle="B"
        why={null}
        declaredBy={null}
        updatedAtLabel={null}
        meaningEditAddress={EDIT_A_DEPENDS_ON_B}
        labels={labels}
        onSelectNode={() => {}}
        onEditRelation={onEditRelation}
        onClose={() => {}}
      />,
    );
    const action = screen.getByTestId("map-edge-edit");
    expect(action.tagName).toBe("BUTTON");
    fireEvent.click(action);
    expect(onEditRelation).toHaveBeenCalledTimes(1);
  });

  it("omits the action for a non-editable edge (null href) — no dead affordance", () => {
    renderPanel(null);
    expect(screen.queryByTestId("map-edge-edit")).not.toBeInTheDocument();
    // the rest of the panel still renders.
    expect(screen.getByTestId("map-edge-sentence")).toBeInTheDocument();
  });
});

describe("OntologyMapEdgePanel — the source document link", () => {
  it("shows the document name and keeps the action in its accessible name", () => {
    renderPanel(EDIT_A_DEPENDS_ON_B, { slug: "storefront", address: docsVaultAddress({ slug: "storefront" }) });
    const link = screen.getByTestId("map-edge-declared-by");

    expect(link.textContent).toBe("storefront.md");
    expect(link.textContent, "a decorative arrow is left in the label").not.toMatch(/[→↗➜⟶»]/);
    expect(link.getAttribute("aria-label")).toContain(labels.openDoc);
    expect(link.getAttribute("aria-label")).toContain("storefront.md");
    expect(link.getAttribute("href")).toBe("/docs/?slug=storefront");
  });
});
