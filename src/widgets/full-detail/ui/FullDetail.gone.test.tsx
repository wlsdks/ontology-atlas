import { render, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { expect, it, vi } from "vitest";

import en from "../../../../messages/en.json";
import { FullDetail } from "./FullDetail";

vi.mock("@/shared/ui/routing/link", () => import("@/tests/helpers/address-link"));

const none = { total: 0, rows: [] };

function open(isGone: boolean) {
  render(
    <IntlProvider locale="en" messages={en}>
      <FullDetail
        node={{ id: "domain:support", title: "Support", kind: "domain", slug: "domains/support", fresh: false, isGone, mtimeConflict: isGone }}
        groups={{ contains: none, usedBy: none, dependsOn: none, belongsTo: none, related: none }}
        reach={{ value: null, waiting: false }}
        bodyMarkdown="Answers customers."
        onSelectNode={vi.fn()}
        onClose={vi.fn()}
      />
    </IntlProvider>,
  );
}

const ONLY_WITH_ITS_FILE = ["full-detail-freshness", "full-detail-copy-path", "full-detail-open-studio", "full-detail-handoff-copy"];

it("keeps the name, path and last text of a concept whose file was deleted, says so, and says or offers nothing that needs the file", () => {
  open(true);
  expect(screen.getByTestId("full-detail-title")).toHaveTextContent("Support");
  expect(screen.getByText("domains/support")).toBeVisible();
  expect(screen.getByText("Answers customers.")).toBeVisible();
  expect(screen.getByTestId("full-detail-gone")).toHaveTextContent(`${en.fullDetail.body.gone} ${en.fullDetail.body.goneText}`);
  expect(screen.queryByTestId("mtime-conflict-badge")).toBeNull();
  expect(screen.queryByText(en.topology.nodeDatasheet.noConnections)).toBeNull();
  for (const part of ONLY_WITH_ITS_FILE) expect(screen.queryByTestId(part)).toBeNull();
});

it("shows them on a concept that has its file", () => {
  open(false);
  expect(screen.queryByTestId("full-detail-gone")).toBeNull();
  for (const part of ONLY_WITH_ITS_FILE) expect(screen.getByTestId(part)).toBeVisible();
});
