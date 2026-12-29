import { act, fireEvent, render as rtlRender, screen, within } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import type { OpenVaultRevisionState } from "@/features/vault-ontology";
import type {
  FilteredSearchRequest,
  ReviewName,
  SearchReply,
  ValueCountRow,
} from "@/shared/lib/open-vault/open-vault-protocol";
import { waitFor } from "@/tests/helpers/wait-for";
import enMessages from "../../../../messages/en.json";

/**
 * Rust stands in with canned facts per concept: its Review value and domain. The fake keeps a row
 * whose title holds the query and whose facts pass every filter, counts the asked pill's values with
 * the other filters applied, and offers Domain: Payments for "payments". The page under test only
 * draws what it is told.
 */
const FACTS: Record<string, { review: ReviewName; domain: string }> = {
  "capability:account-closure": { review: "needs-decision", domain: "domain:customers" },
  "capability:refund-processing": { review: "changed-after", domain: "domain:payments" },
  "capability:shopping-cart": { review: "checked", domain: "domain:orders" },
  "capability:payment-authorization": { review: "not-checked", domain: "domain:payments" },
  "domain:payments": { review: "not-checked", domain: "" },
  "project:online-store": { review: "not-checked", domain: "" },
};

const NODES: KnowledgeGraphNode[] = Object.keys(FACTS).map((id) => ({
  id,
  title: id
    .split(":")[1]!
    .split("-")
    .map((word) => word[0]!.toUpperCase() + word.slice(1))
    .join(" "),
  kind: id.startsWith("domain:") ? "domain" : id.startsWith("project:") ? "project" : "capability",
  projectIds: [],
  evidenceIds: [],
  lastApprovedAt: new Date("2026-04-27T00:00:00Z"),
  lastApprovedBy: "test",
}));

/** One project card, which the ranker lists for an empty query; a filter takes it out. */
const PROJECTS = [{ slug: "online-store", name: "Online Store", updatedAt: new Date("2026-04-20T00:00:00Z") }] as unknown as import("@/entities/project").Project[];

const REVIEW_ORDER: ReviewName[] = ["needs-decision", "changed-after", "checked", "not-checked", "code-changed"];

const asked = vi.hoisted(() => ({ requests: [] as FilteredSearchRequest[] }));

function reply(request: FilteredSearchRequest): SearchReply {
  const query = request.query.trim().toLowerCase();
  const offeredWord = request.offer && query.includes("payments");
  const rest = offeredWord ? query.replace("payments", "").trim() : query;
  const passes = (id: string, skipReview = false) => {
    const facts = FACTS[id]!;
    const review = request.filters?.review ?? [];
    const domains = request.filters?.domains ?? [];
    return (skipReview || review.length === 0 || review.includes(facts.review)) && (domains.length === 0 || domains.includes(facts.domain));
  };
  const kept = NODES.flatMap((node, position) => (node.title.toLowerCase().includes(query) && passes(node.id) ? [{ node, position }] : []));
  const counts: ValueCountRow[] | undefined =
    request.count === "review"
      ? REVIEW_ORDER.map((value) =>
          value === "code-changed"
            ? { value: { key: "review", value }, unknown: "not-compared" as const }
            : {
                value: { key: "review", value },
                count: NODES.filter((node) => node.title.toLowerCase().includes(query) && passes(node.id, true) && FACTS[node.id]!.review === value).length,
              },
        )
      : undefined;
  return {
    stamp: request.stamp,
    rows: kept.slice(0, request.limit).map(({ position }) => ({ node: position, score: query ? 6 : 0 })),
    total: kept.length,
    totalByKind: {},
    conceptCount: NODES.length,
    ...(counts ? { counts } : {}),
    ...(offeredWord ? { offered: { values: [{ key: "domain", value: "domain:payments" }], count: 2, rest } } : {}),
  };
}

vi.mock("@/shared/lib/open-vault/tauri-open-vault", () => ({
  searchOpenVault: async (request: FilteredSearchRequest) => {
    asked.requests.push(request);
    return reply(request);
  },
  rankOpenVaultProjects: async (request: { stamp: { openId: number; revision: number; request: number } }) => ({ stamp: request.stamp, rows: [], total: 0 }),
}));

vi.mock("@/shared/lib/vault-folder/vault-index/use-vault-index-hits", () => ({
  useVaultIndexHits: () => ({ hits: undefined, status: null, text: { kind: "answered", index: "ready" }, askAgain: () => {} }),
}));

const { GlobalSearch } = await import("./GlobalSearch");

const filters = enMessages.searchWidgets.globalSearch.filters;
const REVISION: OpenVaultRevisionState = {
  status: "acknowledged",
  revision: { identity: { openId: 1, revision: 1 }, nodes: NODES, documents: [], projects: [], renew: async () => false },
};

beforeAll(() => {
  class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- test-only jsdom polyfill
  (globalThis as any).ResizeObserver = ResizeObserverStub;
  window.HTMLElement.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  asked.requests.length = 0;
});

function renderSearch(props: Partial<Parameters<typeof GlobalSearch>[0]> = {}) {
  return rtlRender(
    <IntlProvider locale="en" messages={enMessages}>
      <GlobalSearch open onMap onOpenChange={() => {}} nodes={NODES} onSelectNode={() => {}} revisionState={REVISION} folderScope="folder" projects={PROJECTS} onSelectProject={() => {}} {...props} />
    </IntlProvider>,
  );
}

const field = () => screen.getByRole("combobox");
const pillRow = () => screen.getByRole("group", { name: filters.ariaLabel });
const pill = (name: string) => within(pillRow()).getByRole("button", { name });

async function settled() {
  await waitFor(() => expect(screen.getByTestId("global-search-list")).toHaveAttribute("aria-busy", "false"));
}

async function openReview() {
  fireEvent.click(pill(filters.review));
  await waitFor(() => expect(screen.getByTestId("global-search-filter-values")).toBeInTheDocument());
}

describe("GlobalSearch filters on the map", () => {
  it("shows six idle pills with no number, Relations saying it needs a selection, and none off the map", async () => {
    renderSearch();
    await settled();
    const names = within(pillRow())
      .getAllByRole("button")
      .map((button) => button.getAttribute("aria-label"));
    expect(names).toEqual(["Domain", "Kind", "Review", "Created by", "Changed", "Relations: select on map"]);
    expect(pillRow().textContent).not.toMatch(/\d/);
    for (const button of within(pillRow()).getAllByRole("button")) expect(button).toHaveAttribute("aria-expanded", "false");
    expect(asked.requests.at(-1)).not.toHaveProperty("count");
  });

  it("lists every Review value with its count before applying, a 0 disabled, and the unknown one with its own action row", async () => {
    renderSearch();
    await settled();
    await openReview();
    expect(asked.requests.at(-1)?.count).toBe("review");
    const options = within(screen.getByTestId("global-search-filter-values")).getAllByRole("option");
    expect(options.map((option) => option.getAttribute("aria-label") ?? option.textContent)).toEqual([
      `${filters.reviewNeedsDecision}, 1`,
      `${filters.reviewChangedAfter}, 1`,
      `${filters.reviewChecked}, 1`,
      `${filters.reviewNotChecked}, 3`,
      `${filters.reviewCodeChanged}, ${filters.codeNotCompared}`,
      filters.connectCode,
    ]);
    expect(options[4]).toHaveAttribute("aria-disabled", "true");
    expect(options[5]).not.toHaveAttribute("aria-disabled", "true");
    // No option nests a control.
    for (const option of options) expect(option.querySelector("button, a")).toBeNull();
    expect(pill(filters.review)).toHaveAttribute("aria-expanded", "true");
  });

  it("disables a value that would leave nothing", async () => {
    renderSearch();
    await settled();
    fireEvent.change(field(), { target: { value: "payment" } });
    await settled();
    await openReview();
    const needsDecision = screen.getByRole("option", { name: `${filters.reviewNeedsDecision}, 0` });
    expect(needsDecision).toHaveAttribute("aria-disabled", "true");
  });

  it("narrows in place on Review: the dialog stays, lists the concept, and the head offers Open in Review", async () => {
    const onOpenReview = vi.fn();
    const onOpenChange = vi.fn();
    renderSearch({ onOpenReview, onOpenChange });
    await settled();
    await openReview();
    fireEvent.click(screen.getByRole("option", { name: `${filters.reviewNeedsDecision}, 1` }));
    await waitFor(() => expect(screen.getByTestId("global-search-shown-of-total")).toHaveTextContent("1 of 6"));
    expect(asked.requests.at(-1)?.filters?.review).toEqual(["needs-decision"]);
    expect(document.querySelector('[cmdk-item][data-value="ontology:capability:account-closure"]')).not.toBeNull();
    expect(screen.getAllByRole("option")).toHaveLength(1);
    expect(document.querySelector('[cmdk-item][data-value^="project:"]')).toBeNull();
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(pill(`${filters.review}: ${filters.reviewNeedsDecision}`)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("global-search-open-review"));
    expect(onOpenReview).toHaveBeenCalledTimes(1);
  });

  it("offers the typed value first, keeps the first result current, and applies it by ArrowUp then Enter", async () => {
    const onSelectNode = vi.fn();
    renderSearch({ onSelectNode });
    await settled();
    fireEvent.change(field(), { target: { value: "payments" } });
    await waitFor(() => expect(screen.getByTestId("global-search-offered")).toBeInTheDocument());
    const offered = screen.getByTestId("global-search-offered");
    expect(offered).toHaveAttribute("aria-label", `${filters.offered.replace("{filter}", "Domain").replace("{value}", "Payments")}, 2`);
    expect(screen.getAllByRole("option")[0]).toBe(offered);
    expect(offered).toHaveAttribute("aria-selected", "false");
    expect(screen.getAllByRole("option")[1]).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(field(), { key: "ArrowUp" });
    await waitFor(() => expect(offered).toHaveAttribute("aria-selected", "true"));
    fireEvent.keyDown(field(), { key: "Enter" });
    await waitFor(() => expect(pill("Domain: Payments")).toBeInTheDocument());
    expect(field()).toHaveValue("");
    expect(onSelectNode).not.toHaveBeenCalled();
  });

  it("opens the first result on Enter after typing, as without filters", async () => {
    const onSelectNode = vi.fn();
    renderSearch({ onSelectNode });
    await settled();
    fireEvent.change(field(), { target: { value: "payments" } });
    await waitFor(() => expect(screen.getByTestId("global-search-offered")).toBeInTheDocument());
    fireEvent.keyDown(field(), { key: "Enter" });
    await waitFor(() => expect(onSelectNode).toHaveBeenCalledWith(expect.objectContaining({ id: "domain:payments" })));
  });

  it("opens the first result when Enter comes before the answer", async () => {
    const onSelectNode = vi.fn();
    renderSearch({ onSelectNode });
    await settled();
    fireEvent.change(field(), { target: { value: "payments" } });
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(onSelectNode).not.toHaveBeenCalled();
    await waitFor(() => expect(onSelectNode).toHaveBeenCalledWith(expect.objectContaining({ id: "domain:payments" })));
    expect(onSelectNode).toHaveBeenCalledTimes(1);
  });

  it("removes the last pill with Backspace in an empty field and a focused pill with Delete", async () => {
    renderSearch();
    await settled();
    await openReview();
    fireEvent.click(screen.getByRole("option", { name: `${filters.reviewChecked}, 1` }));
    await waitFor(() => expect(pill(`${filters.review}: ${filters.reviewChecked}`)).toBeInTheDocument());
    fireEvent.keyDown(field(), { key: "Backspace" });
    await waitFor(() => expect(pill(filters.review)).toBeInTheDocument());
    await openReview();
    fireEvent.click(screen.getByRole("option", { name: `${filters.reviewChecked}, 1` }));
    const active = await waitFor(() => pill(`${filters.review}: ${filters.reviewChecked}`));
    act(() => active.focus());
    fireEvent.keyDown(active, { key: "Delete" });
    await waitFor(() => expect(pill(filters.review)).toBeInTheDocument());
    expect(document.activeElement).toBe(pill(filters.review));
  });

  it("moves between pills with the arrows from Tab in the field", async () => {
    renderSearch();
    await settled();
    act(() => field().focus());
    fireEvent.keyDown(field(), { key: "Tab" });
    expect(document.activeElement).toBe(pill("Domain"));
    fireEvent.keyDown(pill("Domain"), { key: "ArrowRight" });
    expect(document.activeElement).toBe(pill("Kind"));
    fireEvent.keyDown(pill("Kind"), { key: "End" });
    expect(document.activeElement).toBe(pill("Relations: select on map"));
  });

  it("goes back to the field on Escape from values a pointer opened, and to the pill from values a key opened", async () => {
    renderSearch();
    await settled();
    await openReview();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByTestId("global-search-filter-values")).not.toBeInTheDocument();
    expect(field()).toHaveFocus();

    pill(filters.review).focus();
    fireEvent.keyDown(pill(filters.review), { key: "Enter" });
    await waitFor(() => expect(screen.getByTestId("global-search-filter-values")).toBeInTheDocument());
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(pill(filters.review)).toHaveFocus();
  });

  it("says Relations needs a selection when nothing is selected, and counts nothing", async () => {
    renderSearch();
    await settled();
    fireEvent.click(pill("Relations: select on map"));
    expect(await screen.findByTestId("global-search-relations-select")).toHaveTextContent(filters.relationsSelectFirst);
    expect(asked.requests.at(-1)).not.toHaveProperty("count");
  });

  it("names the value to remove when the filters leave nothing, with Rust's count without it", async () => {
    renderSearch();
    await settled();
    await openReview();
    fireEvent.click(screen.getByRole("option", { name: `${filters.reviewNeedsDecision}, 1` }));
    await waitFor(() => expect(screen.getByTestId("global-search-shown-of-total")).toHaveTextContent("1 of 6"));
    fireEvent.change(field(), { target: { value: "payment" } });
    const empty = await screen.findByTestId("global-search-filters-empty");
    await waitFor(() => expect(empty).toHaveTextContent("Without Needs a decision, 2 concepts show."));
    expect(screen.getByTestId("global-search-shown-of-total")).toHaveTextContent("0 of 6");
    expect(screen.queryByTestId("global-search-open-review")).toBeNull();
    fireEvent.click(within(empty).getByRole("button", { name: "Remove Needs a decision" }));
    await waitFor(() => expect(screen.queryByTestId("global-search-filters-empty")).toBeNull());
    expect(field()).toHaveValue("payment");
  });
});

describe("GlobalSearch off the map", () => {
  it("keeps today's chip row and asks without filters", async () => {
    rtlRender(
      <IntlProvider locale="en" messages={enMessages}>
        <GlobalSearch open onOpenChange={() => {}} nodes={NODES} onSelectNode={() => {}} revisionState={REVISION} folderScope="folder" />
      </IntlProvider>,
    );
    await settled();
    expect(screen.queryByRole("group", { name: filters.ariaLabel })).toBeNull();
    expect(asked.requests.at(-1)).not.toHaveProperty("filters");
    expect(asked.requests.at(-1)).not.toHaveProperty("offer");
  });
});
