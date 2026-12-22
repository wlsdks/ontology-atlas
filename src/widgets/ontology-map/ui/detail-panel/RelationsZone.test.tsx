import { act, fireEvent, render, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import type React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import enMessages from "../../../../../messages/en.json";
import type { ConceptReach, ReachRow } from "../../model/concept-reach";
import type { DatasheetConnection } from "@/entities/knowledge-graph";
import { buildConnectionGroups } from "./map-datasheet";
import { RelationsZone } from "./RelationsZone";
import type { OntologyMapDetailPanelLabels } from "./detail-panel-props";

const labels = {
  noConnections: "no relations recorded yet · relations are declared in frontmatter",
  domainLinks: (count: number) => `${count} links with this domain`,
  openFullDetail: "View details",
} as OntologyMapDetailPanelLabels;

const reachRow = (id: string, line: ReachRow["line"], extra: Partial<ReachRow> = {}): ReachRow => ({
  id, label: id.split(":")[1]!, kind: id.split(":")[0]!, line, links: null, neededBy: 0, ...extra,
});
const conn = (id: string, relationType: string, direction: "incoming" | "outgoing", extra: Partial<DatasheetConnection> = {}): DatasheetConnection => ({
  id, title: id.split(":")[1]!, kind: id.split(":")[0]!, relationType, direction, ...extra,
});
const noReach: ConceptReach = { needs: [], neededBy: [], other: [] };

type ZoneProps = Partial<React.ComponentProps<typeof RelationsZone>> & { onPanelKeyDown?: () => void };

function zone(props: ZoneProps) {
  return (
    <IntlProvider locale="en" messages={enMessages}>
      <div data-testid="map-detail-panel" onKeyDown={props.onPanelKeyDown}>
        <RelationsZone
          kind={props.kind ?? "capability"}
          reach={props.reach === undefined ? noReach : props.reach}
          groups={props.groups ?? buildConnectionGroups([])}
          labels={labels}
          onSelectConnection={props.onSelectConnection ?? vi.fn()}
          onHoverConnection={props.onHoverConnection}
          onOpenFullDetail={props.onOpenFullDetail}
        />
      </div>
    </IntlProvider>
  );
}

function renderZone(props: ZoneProps = {}) {
  const onSelectConnection = props.onSelectConnection ?? vi.fn();
  const onHoverConnection = props.onHoverConnection ?? vi.fn();
  const view = render(zone({ ...props, onSelectConnection, onHoverConnection }));
  return { ...view, onSelectConnection, onHoverConnection };
}

afterEach(() => vi.useRealTimers());

describe("RelationsZone reasons", () => {
  const reach: ConceptReach = {
    needs: [reachRow("capability:pay", "needs"), reachRow("capability:tax", "needs")],
    neededBy: [],
    other: [],
  };
  const reason = "Payment must clear before an order exists, because a failed charge would leave a shipped order nobody paid for.";
  const groups = buildConnectionGroups([conn("capability:pay", "depends_on", "outgoing", { reason }), conn("capability:tax", "depends_on", "outgoing")]);

  it("shows the reason on keyboard focus, and Escape hides it before it reaches the panel", () => {
    const onPanelKey = vi.fn();
    const { container } = renderZone({ reach, groups, onPanelKeyDown: onPanelKey });
    const pay = container.querySelector<HTMLElement>('[data-datasheet-connection="capability:pay"]')!;
    act(() => pay.focus());
    expect(screen.getByTestId("map-edge-hover-why")).toHaveTextContent(reason);
    fireEvent.keyDown(pay, { key: "Escape" });
    expect(screen.queryByTestId("map-edge-hover-card")).toBeNull();
    expect(onPanelKey).not.toHaveBeenCalled();
    fireEvent.keyDown(pay, { key: "Escape" });
    expect(onPanelKey).toHaveBeenCalledTimes(1);
  });

  it("takes the reason away with the row it was for", () => {
    const { container, rerender } = renderZone({ reach, groups });
    act(() => container.querySelector<HTMLElement>('[data-datasheet-connection="capability:pay"]')!.focus());
    expect(screen.getByTestId("map-edge-hover-card")).toBeInTheDocument();
    rerender(zone({ reach: { ...reach, needs: reach.needs.slice(1) }, groups }));
    expect(screen.queryByTestId("map-edge-hover-card")).toBeNull();
  });
});

describe("RelationsZone keyboard", () => {
  it("takes one Tab stop and moves across both groups with the arrow keys, Home and End", () => {
    const { container } = renderZone({
      reach: { needs: [reachRow("capability:a", "needs"), reachRow("capability:b", "needs")], neededBy: [reachRow("capability:c", "neededBy")], other: [] },
    });
    const rows = [...container.querySelectorAll<HTMLElement>("[data-reach-row]")];
    expect(rows.map((row) => row.tabIndex)).toEqual([0, -1, -1]);
    act(() => rows[0]!.focus());
    fireEvent.keyDown(rows[0]!, { key: "ArrowDown" });
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(rows[2]);
    fireEvent.keyDown(rows[2]!, { key: "Home" });
    expect(document.activeElement).toBe(rows[0]);
    fireEvent.keyDown(rows[0]!, { key: "End" });
    expect(document.activeElement).toBe(rows[2]);
    expect(rows.map((row) => row.tabIndex)).toEqual([-1, -1, 0]);
  });
});

describe("RelationsZone containment", () => {
  const inOrders = buildConnectionGroups([conn("domain:Orders", "contains", "incoming")]);

  it("says what holds the concept before saying it has no other relations", () => {
    const { onSelectConnection } = renderZone({ groups: inOrders });
    expect(screen.getByTestId("map-detail-panel-inside")).toHaveTextContent("Inside the Orders domain");
    expect(screen.getByTestId("map-detail-panel-no-others")).toHaveTextContent("No relations to other concepts yet");
    expect(screen.queryByText(labels.noConnections)).toBeNull();
    fireEvent.click(screen.getByTestId("map-detail-panel-inside"));
    expect(onSelectConnection).toHaveBeenCalledWith("domain:Orders");
  });

  it("names the closest holder, and leaves the other line out beside real relations", () => {
    renderZone({
      kind: "element",
      reach: { needs: [reachRow("element:pay", "needs")], neededBy: [], other: [] },
      groups: buildConnectionGroups([conn("domain:Orders", "contains", "incoming"), conn("capability:Refund", "contains", "incoming")]),
    });
    expect(screen.getByTestId("map-detail-panel-inside")).toHaveTextContent("Inside the Refund capability");
    expect(screen.queryByTestId("map-detail-panel-no-others")).toBeNull();
  });
});
