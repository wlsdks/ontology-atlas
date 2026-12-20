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

  it('offers to open a folder, never the app\'s own download', () => {
    renderEmpty(0, "no-projects");
    const panel = screen.getByRole("status");
    expect(panel).not.toHaveTextContent("macOS 앱");
    expect(panel).toHaveTextContent(EMPTY.bodyNoProjectsPicker);
    const links = screen.getAllByRole("link").map((a) => a.getAttribute("href"));
    expect(links).not.toContain("/download/");
  });
});
