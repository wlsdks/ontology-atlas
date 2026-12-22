import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { FullDetailGroupView } from "../lib/full-detail-groups";
import { FullDetailGroupsPanel } from "./FullDetailGroupsPanel";

const labels = {
  containsTitle: "Contains",
  usedByTitle: "Incoming",
  dependsOnTitle: "Outgoing",
  belongsToTitle: "Part of",
  relatedTitle: "Related",
  freshDotTitle: "Recent",
  directLinks: (count: number) => `Direct ${count}`,
  domainCount: (count: number) => `${count} domains`,
  domainLinks: (count: number) => `${count} links`,
  caption: "Not all are dependencies.",
  empty: "None yet",
  showAll: (count: number) => `Show all (${count})`,
  showFewer: "Show fewer",
};

const view = (count: number): FullDetailGroupView => ({
  total: count,
  rows: Array.from({ length: count }, (_, index) => ({ id: `element:e${index}`, title: `E${index}`, kind: "element", childCount: 0, fresh: false })),
});
const none = view(0);

function renderGroups(groups: Partial<Record<"contains" | "usedBy" | "dependsOn" | "belongsTo" | "related", FullDetailGroupView>>) {
  const { container } = render(
    <FullDetailGroupsPanel
      groups={{ contains: none, usedBy: none, dependsOn: none, belongsTo: none, related: none, ...groups }}
      labels={labels}
      onSelectNode={vi.fn()}
      action={<a href="/edit">Edit</a>}
    />,
  );
  return (group: string) => container.querySelectorAll(`[data-fulldetail-group="${group}"] [data-fulldetail-row]`).length;
}

describe("FullDetailGroupsPanel", () => {
  it("shows five of a long group and opens the rest in place", () => {
    const rows = renderGroups({ contains: view(19) });
    expect(rows("contains")).toBe(5);
    fireEvent.click(screen.getByText("Show all (19)"));
    expect(rows("contains")).toBe(19);
    fireEvent.click(screen.getByText("Show fewer"));
    expect(rows("contains")).toBe(5);
  });

  it("shows a group one row over the limit whole", () => {
    const rows = renderGroups({ usedBy: view(6) });
    expect(rows("used-by")).toBe(6);
    expect(screen.queryByText(/Show all/)).toBeNull();
  });

  it("says there are none and still offers to make one", () => {
    renderGroups({});
    expect(screen.getByText("None yet")).toBeInTheDocument();
    expect(screen.getByText("Edit")).toBeInTheDocument();
  });
});
