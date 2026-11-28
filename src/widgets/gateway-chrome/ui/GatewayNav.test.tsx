import { describe, expect, it, vi } from "vitest";
import { render as rtlRender, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import enMessages from "../../../../messages/en.json";
import { GatewayNav } from "./GatewayNav";

/**
 * The gateway chrome at `/`, `/download`, `/guide` and `/changelog`: the brand travels with it, and
 * it offers a reading link only where the page does not already carry one.
 */

let pathname = "/";

vi.mock("@/shared/ui/routing/link", () => import("@/tests/helpers/address-link"));
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const { navigateRecorder } = await import("@/tests/helpers/navigate-recorder");
  return { ...(await importOriginal<typeof import("@tanstack/react-router")>()), useNavigate: () => navigateRecorder({ replace: () => {} }) };
});
vi.mock("@/shared/lib/navigation/use-committed-address", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/navigation/use-committed-address")>()),
  useCommittedAddress: () => ({ pathname: pathname, searchString: "" }),
}));

function renderAt(path: string) {
  pathname = path;
  return rtlRender(
    <IntlProvider locale="en" messages={enMessages}>
      <GatewayNav />
    </IntlProvider>,
  );
}

describe("GatewayNav", () => {
  it("carries the gateway brand identity at every gateway address", () => {
    for (const path of ["/", "/download", "/guide", "/changelog"]) {
      const view = renderAt(path);
      expect(screen.getByTestId("gateway-brand-mark")).toBeInTheDocument();
      expect(screen.getByText("Ontology Atlas")).toBeInTheDocument();
      view.unmount();
    }
  });

  it("names the current page in the breadcrumb everywhere except the gateway root", () => {
    const atRoot = renderAt("/");
    expect(screen.queryByText("Guide", { selector: '[aria-current="page"]' })).toBeNull();
    atRoot.unmount();

    renderAt("/guide");
    expect(screen.getByText("Guide", { selector: 'span[aria-current="page"]' })).toBeInTheDocument();
  });

  it("offers the changelog chip only where the page does not already carry the changelog", () => {
    const atRoot = renderAt("/");
    expect(screen.queryByTestId("gateway-nav-changelog")).toBeNull();
    atRoot.unmount();

    const atDownload = renderAt("/download");
    expect(screen.queryByTestId("gateway-nav-changelog")).toBeNull();
    atDownload.unmount();

    renderAt("/guide");
    expect(screen.getByTestId("gateway-nav-changelog")).toBeInTheDocument();
  });
});
