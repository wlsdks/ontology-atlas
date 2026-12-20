import { cleanup, render, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import koMessages from "../../../../messages/ko.json";
import { railDestinationsForVaultShape } from "@/shared/config/destinations";
import { AppNavRail } from "./AppNavRail";

const mocks = vi.hoisted(() => ({ pathname: "/work-status/" }));

vi.mock("@/shared/ui/routing/link", () => import("@/tests/helpers/address-link"));
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const { navigateRecorder } = await import("@/tests/helpers/navigate-recorder");
  return { ...(await importOriginal<typeof import("@tanstack/react-router")>()), useNavigate: () => navigateRecorder({ push: vi.fn(), replace: vi.fn() }) };
});
vi.mock("@/shared/lib/navigation/use-committed-address", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/navigation/use-committed-address")>()),
  useCommittedAddress: () => ({ pathname: mocks.pathname, searchString: "" }),
}));

const codebaseRail = railDestinationsForVaultShape({ map: true, wiki: false, organization: false });
const wikiRail = railDestinationsForVaultShape({ map: false, wiki: true, organization: false });

function renderRail(props: Partial<Parameters<typeof AppNavRail>[0]> = {}) {
  return render(
    <IntlProvider locale="ko" messages={koMessages}>
      <AppNavRail visibleDestinations={codebaseRail} {...props} />
    </IntlProvider>,
  );
}

const tile = (id: string) => screen.getByTestId(`app-nav-rail-item-${id}`);

afterEach(() => {
  cleanup();
  mocks.pathname = "/work-status/";
});

describe("Agent setup on a codebase rail", () => {
  it("keeps the Agents tile selected on Agent setup", () => {
    mocks.pathname = "/agents/";
    renderRail({ agentInstalled: true });
    expect(screen.queryByTestId("app-nav-rail-item-agents")).toBeNull();
    expect(tile("workStatus")).toHaveAttribute("aria-current", "page");
  });

  it("opens the board while an agent is installed or before detection answers", () => {
    for (const agentInstalled of [true, null]) {
      renderRail({ agentInstalled });
      expect(tile("workStatus").getAttribute("href")).toBe("/work-status/?focus=main");
      cleanup();
    }
  });

  it("opens Agent setup in one press while no agent is installed, or while a finished install is unseen, which it counts", () => {
    renderRail({ agentInstalled: false });
    expect(tile("workStatus").getAttribute("href")).toBe("/agents/?focus=main");
    expect(screen.queryByTestId("app-nav-rail-badge-workStatus")).toBeNull();
    cleanup();
    renderRail({ agentInstalled: true, agentsNoticeCount: 1 });
    expect(tile("workStatus").getAttribute("href")).toBe("/agents/?focus=main");
    expect(screen.getByTestId("app-nav-rail-badge-workStatus")).toHaveTextContent(/^1$/);
    expect(screen.queryByTestId("app-nav-rail-badge-architecture")).toBeNull();
    expect(tile("architecture").getAttribute("href")).toBe("/architecture/?focus=main");
  });
});

describe("Agent setup on a wiki rail", () => {
  it("keeps its own tile, selected and badged, and leaves no Agents board tile", () => {
    mocks.pathname = "/agents/";
    renderRail({ visibleDestinations: wikiRail, agentInstalled: false, agentsNoticeCount: 1 });
    expect(tile("agents")).toHaveAttribute("aria-current", "page");
    expect(tile("agents").getAttribute("href")).toBe("/agents/?focus=main");
    expect(screen.getByTestId("app-nav-rail-badge-agents")).toHaveTextContent(/^1$/);
    expect(screen.queryByTestId("app-nav-rail-item-workStatus")).toBeNull();
  });
});
