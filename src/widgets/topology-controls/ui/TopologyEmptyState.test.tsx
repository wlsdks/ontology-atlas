import { render, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { describe, expect, it, vi } from "vitest";
import koMessages from "../../../../messages/ko.json";
import { TopologyEmptyState } from "./TopologyEmptyState";

vi.mock("@/shared/ui/routing/link", () => import("@/tests/helpers/address-link"));

/*
 * Read from the catalogue, not pinned as literals: these tests guard which string is chosen
 * (`documentation.md`).
 */
const EMPTY = koMessages.topology.empty;

function renderEmpty(conceptCount: number, reason?: "no-projects" | "no-relations") {
  return render(
    <IntlProvider locale="ko" messages={koMessages}>
      <TopologyEmptyState conceptCount={conceptCount} reason={reason} />
    </IntlProvider>,
  );
}

describe("TopologyEmptyState", () => {
  it('stands under the same constellation as the start steps', () => {
    renderEmpty(3, "no-relations");
    expect(document.querySelector('[data-map-start-art] [data-constellation-mark="project"]')).not.toBeNull();
  });

  it('shows the recovery CTA with a clear screen name when there are no projects', () => {
    renderEmpty(0);
    expect(
      screen.getByRole("status", { name: new RegExp(EMPTY.titleNoProjects) }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole("link")).toHaveLength(1);
  });

  /*
   * The `/ontology/` route redirects back to this screen with INDEX expanded, so with no concepts
   * the offer
   * is a dead end; the link itself is asserted, not only the count.
   */
  it('says an agent is drawing the first map, and offers no create door, while its turn runs on an empty folder', () => {
    render(
      <IntlProvider locale="ko" messages={koMessages}>
        <TopologyEmptyState conceptCount={0} agentBuilding canCreateNode onCreateNode={() => {}} />
      </IntlProvider>,
    );
    expect(screen.getByRole("status", { name: new RegExp(EMPTY.titleAgentBuilding) })).toBeInTheDocument();
    expect(screen.queryByText(EMPTY.titleNoProjects), 'the folder was called empty while the agent filled it').not.toBeInTheDocument();
    expect(screen.queryByTestId("empty-create-node")).not.toBeInTheDocument();
  });

  it('says an agent is filling in the map, and offers no create door, while its turn writes into a map without relations', () => {
    render(
      <IntlProvider locale="ko" messages={koMessages}>
        <TopologyEmptyState conceptCount={1} reason="no-relations" agentBuilding canCreateNode onCreateNode={() => {}} />
      </IntlProvider>,
    );
    expect(screen.getByRole("status", { name: new RegExp(EMPTY.titleAgentFilling) })).toBeInTheDocument();
    expect(screen.queryByText(EMPTY.titleNoDeps), 'the card invited a hand-made relation while the agent wrote').not.toBeInTheDocument();
    expect(screen.queryByTestId("empty-create-node")).not.toBeInTheDocument();
  });

  it('keeps the build-from-code door on an empty folder it can write to, and sends from it', () => {
    const build = vi.fn();
    render(
      <IntlProvider locale="ko" messages={koMessages}>
        <TopologyEmptyState conceptCount={0} canCreateNode onCreateNode={() => {}} onBuildFromCode={build} />
      </IntlProvider>,
    );
    const door = screen.getByTestId("empty-build-from-code");
    expect(door).toHaveTextContent(EMPTY.ctaBuildFromCode);
    door.click();
    expect(build).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("empty-create-node")).toBeInTheDocument();
  });

  it('offers the build-from-code door only on an empty folder, with an agent and a folder to write', () => {
    const cases = [
      { conceptCount: 2, reason: "no-relations" as const, canCreateNode: true, onBuildFromCode: () => {} },
      { conceptCount: 0, canCreateNode: false, onBuildFromCode: () => {} },
      { conceptCount: 0, canCreateNode: true, onBuildFromCode: null },
    ];
    for (const props of cases) {
      const { unmount } = render(
        <IntlProvider locale="ko" messages={koMessages}>
          <TopologyEmptyState {...props} onCreateNode={() => {}} />
        </IntlProvider>,
      );
      expect(screen.queryByTestId("empty-build-from-code"), JSON.stringify({ ...props, onBuildFromCode: Boolean(props.onBuildFromCode) })).not.toBeInTheDocument();
      unmount();
    }
  });

  it('does not suggest browsing when there are no concepts', () => {
    renderEmpty(0);
    expect(screen.queryByText(EMPTY.ctaTree)).not.toBeInTheDocument();
  });

  it('lets the user expand the list by browsing when concepts exist', () => {
    renderEmpty(1, "no-relations");
    expect(screen.getByText(EMPTY.ctaTree).closest("a")).toHaveAttribute(
      "href",
      expect.stringContaining("/ontology"),
    );
  });

  it('does not frame the secondary hint as a separate notice box', () => {
    renderEmpty(1, "no-relations");
    const hint = screen.getByText(
      EMPTY.crossViewHint,
    );
    expect(hint.className).not.toContain("rounded-md");
    expect(hint.className).not.toContain("border");
  });

  it('leads with creating a relation in storage and editing when there are no relations', () => {
    renderEmpty(1, "no-relations");
    const panel = screen.getByRole("status", {
      name: /아직 그릴 관계가 없어요/,
    });

    expect(panel).toHaveTextContent("지도 · 개념 1개 · 관계 0개");
    expect(panel).toHaveTextContent(EMPTY.bodyNoDeps);
  });

  it('offers to open a folder, never the app\'s own download', () => {
    renderEmpty(0, "no-projects");
    const panel = screen.getByRole("status");
    expect(panel).not.toHaveTextContent("macOS 앱");
    expect(panel).toHaveTextContent(EMPTY.bodyNoProjectsPicker);
    const links = screen.getAllByRole("link").map((a) => a.getAttribute("href"));
    expect(links).not.toContain("/download/");
  });

  it('prefers the empty-project notice for reason no-projects even with a projectCount', () => {
    renderEmpty(1, "no-projects");
    expect(
      screen.getByRole("status", { name: new RegExp(EMPTY.titleNoProjects) }),
    ).toBeInTheDocument();
  });

  it('describes the map state instead of internal topology terms in Korean', () => {
    renderEmpty(0);
    const panel = screen.getByRole("status");
    expect(panel).toHaveTextContent(EMPTY.titleNoProjects);
    expect(panel).not.toHaveTextContent("TOPOLOGY");
    expect(panel).not.toHaveTextContent("토폴로지");
    /*
     * The first sentence must not use the schema kind `project`; the count is the graph's node
     * count.
     */
    expect(panel).not.toHaveTextContent("프로젝트");
    expect(panel).toHaveTextContent("개념");
  });

  it('renders as a small status panel rather than a large card', () => {
    renderEmpty(0);
    const panel = screen.getByRole("status");
    // The radius comes from a ramp token.
    expect(panel.className).toContain("rounded-[var(--radius-panel)]");
    expect(panel.className).not.toContain("rounded-2xl");
    expect(panel.className).not.toContain("p-8");
  });

  it('gives every recovery action the same width', () => {
    /* Actions are one equal-width vertical set, not width-by-copy wrapping. */
    render(
      <IntlProvider locale="ko" messages={koMessages}>
        <TopologyEmptyState conceptCount={0} canCreateNode onCreateNode={vi.fn()} />
      </IntlProvider>,
    );
    const actions = [...screen.queryAllByRole("link"), ...screen.queryAllByRole("button")];
    expect(actions.length).toBeGreaterThan(1);
    for (const action of actions) {
      expect(action.className).toContain("w-full");
    }
  });

  it('gives every recovery CTA a keyboard focus ring', () => {
    renderEmpty(0);
    // Guards the regression where a keyboard user could not see which recovery action had focus.
    for (const link of screen.getAllByRole("link")) {
      expect(link.className).toContain("focus-visible:ring-2");
      expect(link.className).toContain("focus-visible:outline-hidden");
    }
  });

  it('shows no create-node CTA by default', () => {
    renderEmpty(0);
    expect(screen.queryByTestId("empty-create-node")).not.toBeInTheDocument();
  });

  it('offers one create door, the create card, when a folder is open', () => {
    const onCreateNode = vi.fn();
    render(
      <IntlProvider locale="ko" messages={koMessages}>
        <TopologyEmptyState conceptCount={0} canCreateNode onCreateNode={onCreateNode} />
      </IntlProvider>,
    );
    const button = screen.getByTestId("empty-create-node");
    expect(button).toHaveTextContent(EMPTY.ctaCreateNode);
    expect(document.querySelectorAll('a[href*="workbench=create"]')).toHaveLength(0);
    button.click();
    expect(onCreateNode).toHaveBeenCalledTimes(1);
  });

});
