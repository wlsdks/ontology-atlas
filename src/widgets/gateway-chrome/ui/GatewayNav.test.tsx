import { describe, expect, it, vi } from "vitest";
import { render as rtlRender, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import enMessages from "../../../../messages/en.json";
import { rememberAppScreen } from "@/shared/lib/navigation/last-app-screen";
import { GatewayNav } from "./GatewayNav";

/**
 * The site's chrome: the brand and the four site tabs on every page, the current one marked; in the
 * installed app only Guide and Changelog, since the app offers no download of itself.
 */

let pathname = "/";
let inApp = false;

vi.mock("@/shared/lib/desktop-shell/desktop-shell", () => ({ isDesktopShell: () => inApp }));

vi.mock("@/shared/ui/routing/link", () => import("@/tests/helpers/address-link"));
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const { navigateRecorder } = await import("@/tests/helpers/navigate-recorder");
  return { ...(await importOriginal<typeof import("@tanstack/react-router")>()), useNavigate: () => navigateRecorder({ replace: () => {} }) };
});
vi.mock("@/shared/lib/navigation/use-committed-address", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/navigation/use-committed-address")>()),
  useCommittedAddress: () => ({ pathname: pathname, searchString: "" }),
}));

function renderAt(path: string, { app = false } = {}) {
  pathname = path;
  inApp = app;
  return rtlRender(
    <IntlProvider locale="en" messages={enMessages}>
      <GatewayNav />
    </IntlProvider>,
  );
}

/** Each tab once: the bar's row and the narrow row render the same links, one of them hidden by CSS. */
function tabNames(view: ReturnType<typeof renderAt>): string[] {
  const row = view.getByTestId("site-tabs-bar");
  return [...row.querySelectorAll("a")].map((link) => link.textContent ?? "");
}

describe("GatewayNav", () => {
  it("carries the brand and the four site tabs on every site page", () => {
    for (const path of ["/overview", "/download", "/guide", "/changelog", "/no-such-page"]) {
      const view = renderAt(path);
      expect(screen.getByTestId("gateway-brand-mark")).toBeInTheDocument();
      expect(screen.getByText("Ontology Atlas")).toBeInTheDocument();
      expect(tabNames(view)).toEqual(["Overview", "Download", "Changelog", "Guide"]);
      view.unmount();
    }
  });

  it("marks the current page's tab, a guide chapter included, and none on a page outside the four", () => {
    for (const [path, current] of [
      ["/overview", "Overview"],
      ["/download", "Download"],
      ["/changelog", "Changelog"],
      ["/guide/connect-agent", "Guide"],
    ] as const) {
      const view = renderAt(path);
      const marked = [...view.getByTestId("site-tabs-bar").querySelectorAll('[aria-current="page"]')];
      expect(marked.map((link) => link.textContent)).toEqual([current]);
      view.unmount();
    }
    const missing = renderAt("/no-such-page");
    expect(missing.getByTestId("site-tabs-bar").querySelector('[aria-current="page"]')).toBeNull();
  });

  it("shows only Guide and Changelog in the installed app", () => {
    const view = renderAt("/guide", { app: true });
    expect(tabNames(view)).toEqual(["Changelog", "Guide"]);
  });

  it("leads back to the screen the reader left in the app, and to the app's first screen without one", () => {
    const first = renderAt("/changelog", { app: true });
    expect(first.getByRole("link", { name: "Back to the app" })).toHaveAttribute("href", "/");
    first.unmount();
    rememberAppScreen("/en/library/", "?page=refunds");
    const later = renderAt("/guide", { app: true });
    expect(later.getByRole("link", { name: "Back to the app" })).toHaveAttribute("href", "/library/?page=refunds");
    expect(later.queryByTestId("gateway-brand-mark")).toBeNull();
    later.unmount();
    expect(renderAt("/guide").queryByText("Back to the app")).toBeNull();
  });

  it("moves the window in the app, where these pages draw no title bar, and never on the website", () => {
    const view = renderAt("/guide", { app: true });
    expect(view.getByTestId("download-gnb")).toHaveAttribute("data-tauri-drag-region", "deep");
    view.unmount();
    expect(renderAt("/guide").getByTestId("download-gnb")).not.toHaveAttribute("data-tauri-drag-region");
  });
});
