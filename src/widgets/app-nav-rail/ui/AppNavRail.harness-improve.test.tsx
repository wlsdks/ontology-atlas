import { render, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import enMessages from "../../../../messages/en.json";
import { AppNavRail } from "./AppNavRail";

const mocks = vi.hoisted(() => ({ count: 0, desktop: true }));

vi.mock("@/shared/ui/routing/link", () => import("@/tests/helpers/address-link"));
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const { navigateRecorder } = await import("@/tests/helpers/navigate-recorder");
  return { ...(await importOriginal<typeof import("@tanstack/react-router")>()), useNavigate: () => navigateRecorder({ push: vi.fn(), replace: vi.fn() }) };
});
vi.mock("@/shared/lib/navigation/use-committed-address", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/navigation/use-committed-address")>()),
  useCommittedAddress: () => ({ pathname: "/en/topology/", searchString: "" }),
}));
vi.mock("@/shared/lib/vault-folder/native-vault/tauri-vault-runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/vault-folder/native-vault/tauri-vault-runtime")>()),
  isTauriVaultRuntime: () => mocks.desktop,
}));
vi.mock("./AgentUsageTile", () => ({ AgentUsageTile: () => null }));
vi.mock("../model/use-harness-improve-count", () => ({ useHarnessImproveCount: () => mocks.count }));
vi.mock("../model/use-audience-folder-binding", () => ({ useAudienceFolderBinding: () => undefined }));

function renderRail() {
  return render(
    <IntlProvider locale="en" messages={enMessages}>
      <AppNavRail />
    </IntlProvider>,
  );
}

describe("AppNavRail Harness count", () => {
  beforeEach(() => {
    mocks.count = 0;
    mocks.desktop = true;
  });

  it("opens Improve while proposals wait, counted in the Agents tile's Needs input rather than on its own", () => {
    mocks.count = 2;
    renderRail();
    const item = screen.getByTestId("app-nav-rail-item-architecture");
    expect(item.getAttribute("href")).toContain("view=improve");
    expect(screen.queryByTestId("app-nav-rail-badge-architecture")).toBeNull();
    expect(item).toHaveAccessibleName("Harness");
    const badge = screen.getByTestId("app-nav-rail-badge-workStatus");
    expect(badge).toHaveTextContent(/^2$/);
    expect(badge.getAttribute("aria-hidden")).toBe("true");
    expect(badge.className).not.toMatch(/animate-/);
    expect(screen.getByTestId("app-nav-rail-item-workStatus")).toHaveAccessibleName("Agents, 2 need input");
  });

  it("opens Setup with no badge when nothing waits", () => {
    renderRail();
    const item = screen.getByTestId("app-nav-rail-item-architecture");
    expect(item.getAttribute("href")).not.toContain("view=");
    expect(screen.queryByTestId("app-nav-rail-badge-architecture")).toBeNull();
    expect(item).toHaveAccessibleName("Harness");
  });

  it("reads no count outside the app", () => {
    mocks.desktop = false;
    mocks.count = 3;
    renderRail();
    expect(screen.queryByTestId("app-nav-rail-badge-workStatus")).toBeNull();
    expect(screen.getByTestId("app-nav-rail-item-architecture").getAttribute("href")).not.toContain("view=");
  });
});
