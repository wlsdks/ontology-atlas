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

describe.each([["codebase", codebaseRail], ["wiki", wikiRail]] as const)("Agent setup on a %s rail", (_, rail) => {
  it("has its own tile, selected on its page, that counts a finished install", () => {
    mocks.pathname = "/agents/";
    renderRail({ visibleDestinations: rail, agentsNoticeCount: 1 });
    expect(tile("agents")).toHaveAttribute("aria-current", "page");
    expect(screen.getByTestId("app-nav-rail-badge-agents")).toHaveTextContent(/^1$/);
  });
});

describe("the board of running sessions on a codebase rail", () => {
  it("opens the board and counts no install, whatever agent setup has to say", () => {
    renderRail({ agentsNoticeCount: 1 });
    expect(tile("workStatus")).toHaveAttribute("aria-current", "page");
    expect(tile("agents")).not.toHaveAttribute("aria-current");
    expect(tile("workStatus").getAttribute("href")).toBe("/work-status/?focus=main");
    expect(screen.queryByTestId("app-nav-rail-badge-workStatus")).toBeNull();
  });
});

describe("the count of changed files on Git's tile", () => {
  it.each([
    [30, "30"],
    [99, "99"],
    [1043, "99+"],
  ])("draws %i as %s and speaks the whole number", (count, drawn) => {
    renderRail({ gitDirtyCount: count });
    expect(screen.getByTestId("app-nav-rail-badge-git").textContent).toBe(drawn);
    expect(tile("git")).toHaveAccessibleName(`Git, ${count}`);
  });
});
