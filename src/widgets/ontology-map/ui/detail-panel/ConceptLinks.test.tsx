import { act, render, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import enMessages from "../../../../../messages/en.json";
import type { TicketsSearchOutput } from "@/shared/contract/tickets";
import { invokeOf } from "@/tests/helpers/fake-operations";
import { waitFor } from "@/tests/helpers/wait-for";

import { ConceptLinks, TicketsInFooter, useTicketsLink } from "./ConceptLinks";
import type { ConceptWaysOut } from "./detail-panel-props";

vi.mock("@/shared/ui/routing/link", () => import("@/tests/helpers/address-link"));
const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", async (original) => ({ ...(await original<object>()), invoke, isTauri: () => true }));

let repository = 0;
let asked = 0;
function answers(answer: TicketsSearchOutput) {
  asked = 0;
  invoke.mockImplementation(invokeOf({
    tickets_stamp: () => ({ stamp: "s" }),
    tickets_search: () => {
      asked += 1;
      return answer;
    },
  }));
}
const counted = (count: number): TicketsSearchOutput => ({ kind: "read", rows: Array.from({ length: count }, (_, at) => ({ kind: "newer", number: `T-${at + 1}` })), hasMore: false, isStillReading: false });

function Line({ waysOut, isShown = true }: { waysOut: ConceptWaysOut; isShown?: boolean }) {
  const tickets = useTicketsLink(waysOut, isShown);
  if (waysOut.hasWikiPage) return <ConceptLinks slug={waysOut.slug} tickets={tickets} isBelowNote={false} />;
  return tickets && <TicketsInFooter slug={waysOut.slug} tickets={tickets} />;
}
const show = (more: Partial<ConceptWaysOut> = {}, isShown?: boolean) =>
  render(<Line waysOut={{ slug: "capabilities/pay", hasWikiPage: true, repository: `/shop-${repository}`, map: { openId: 1, revision: 1, look: 0 }, ...more }} isShown={isShown} />, {
    wrapper: ({ children }) => <IntlProvider locale="en" messages={enMessages}>{children}</IntlProvider>,
  });

// No answer of an earlier test is known in the next.
beforeEach(() => { repository += 1; });
afterEach(() => invoke.mockReset());

it("leads to the Wiki's page at once, and to the tickets once they are counted", async () => {
  answers(counted(2));
  show();
  expect(screen.getByTestId("map-detail-panel-why").getAttribute("href")).toContain("tab=parts&part=capabilities");
  expect(screen.queryByTestId("map-detail-panel-tickets")).toBeNull();
  const tickets = await screen.findByTestId("map-detail-panel-tickets");
  expect(tickets).toHaveTextContent("2 tickets");
  expect(tickets.getAttribute("href")).toMatch(/tickets\/?\?place=capabilities/);
});

it("says nothing of no tickets, and nothing where there is no Git", async () => {
  for (const answer of [counted(0), { kind: "unread", why: "no-repository" } as const]) {
    answers(answer);
    repository += 1;
    const { unmount } = show();
    await waitFor(() => expect(asked).toBe(1));
    await act(async () => {});
    expect(screen.queryByTestId("map-detail-panel-tickets")).toBeNull();
    expect(screen.getByTestId("map-detail-panel-links")).toHaveTextContent(/^Why it is this way$/);
    unmount();
  }
});

it("gives an element, which has no page in the Wiki, the tickets alone", async () => {
  answers({ kind: "read", rows: [], hasMore: true, isStillReading: false });
  show({ hasWikiPage: false });
  expect(screen.queryByTestId("map-detail-panel-tickets")).toBeNull();
  expect(await screen.findByTestId("map-detail-panel-tickets")).toHaveTextContent(/^Tickets$/);
  expect(screen.queryByTestId("map-detail-panel-why")).toBeNull();
});

it("reads nothing while the panel is closed, and knows a count of before at once", async () => {
  answers(counted(3));
  const first = show({}, false);
  await act(async () => {});
  expect(invoke).not.toHaveBeenCalled();
  first.unmount();
  const second = show();
  await screen.findByTestId("map-detail-panel-tickets");
  second.unmount();
  show();
  expect(screen.getByTestId("map-detail-panel-tickets")).toHaveTextContent("3 tickets");
});

it("keeps the words it stood with while the panel leaves, also where nobody could count", async () => {
  invoke.mockImplementation(invokeOf({ tickets_stamp: () => { throw new Error("unread"); } }));
  const waysOut: ConceptWaysOut = { slug: "elements/till", hasWikiPage: false, repository: `/shop-${repository}`, map: { openId: 1, revision: 1, look: 0 } };
  const { rerender } = show(waysOut);
  await screen.findByTestId("map-detail-panel-tickets");
  rerender(<Line waysOut={waysOut} isShown={false} />);
  expect(screen.getByTestId("map-detail-panel-tickets")).toHaveTextContent(/^Tickets$/);
});
