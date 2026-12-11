import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import ko from "../../../../messages/ko.json";

const shell = vi.hoisted(() => ({ desktop: false }));
vi.mock("@/shared/lib/desktop-shell/desktop-shell", () => ({ isDesktopShell: () => shell.desktop }));
vi.mock("@/shared/ui/routing/link", () => import("@/tests/helpers/address-link"));
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const { navigateRecorder } = await import("@/tests/helpers/navigate-recorder");
  return { ...(await importOriginal<typeof import("@tanstack/react-router")>()), useNavigate: () => navigateRecorder({ push: () => {}, replace: () => {} }), useRouter: () => ({ history: { back: () => {} } }) };
});
vi.mock("@/shared/lib/navigation/use-committed-address", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/navigation/use-committed-address")>()),
  useCommittedAddress: () => ({ pathname: "/nope", searchString: "" }),
}));

import { NotFoundScreen } from "./NotFoundScreen";
import { RouteErrorScreen } from "./RouteErrorScreen";
import { StandaloneMessagesProvider } from "./standalone-locale";
import { NOT_FOUND_MESSAGES } from "@/i18n/not-found-messages";
import { ROUTE_ERROR_MESSAGES } from "@/i18n/route-error-messages";

const notFoundMessages = NOT_FOUND_MESSAGES;

/** Stands in for the root layout, which hands the boundary its copy. */
function renderRouteError(digest?: string) {
  return render(
    <StandaloneMessagesProvider messages={ROUTE_ERROR_MESSAGES}>
      <RouteErrorScreen digest={digest} onRetry={() => {}} />
    </StandaloneMessagesProvider>,
  );
}

afterEach(() => {
  shell.desktop = false;
  window.history.pushState({}, "", "/");
});

describe("terminal state screens", () => {
  it("the root 404 speaks the URL's locale and sets <html lang>", () => {
    window.history.pushState({}, "", "/ko/nope-xyz/");
    render(<NotFoundScreen standaloneMessages={notFoundMessages} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(ko.notFound.title);
    expect(document.documentElement.lang).toBe("ko");
  });

  it("on the web the one primary is home, and the app's map and search are not offered", () => {
    window.history.pushState({}, "", "/ko/nope-xyz/");
    render(<NotFoundScreen standaloneMessages={notFoundMessages} />);
    const home = screen.getByRole("link", { name: ko.notFound.home });
    expect(home.className).toMatch(/color-indigo-brand/u);
    expect(screen.queryByTestId("not-found-map")).toBeNull();
    expect(screen.queryByTestId("not-found-search")).toBeNull();
  });

  it("in the app the 404 names the address it could not show and offers the map and search", () => {
    shell.desktop = true;
    window.history.pushState({}, "", "/ko/nope/");
    render(<NotFoundScreen standaloneMessages={notFoundMessages} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(ko.notFound.appTitle);
    expect(screen.getByTestId("not-found-address")).toHaveTextContent("/nope");
    expect(screen.getByTestId("not-found-map").getAttribute("href")).toMatch(/\/topology\/?$/u);
    expect(screen.getByTestId("not-found-search")).toBeInTheDocument();
    expect(screen.queryByTestId("not-found-destinations")).toBeNull();
  });

  it("on the web the 404 links to the download page and the guide, labelled in the URL's locale", () => {
    window.history.pushState({}, "", "/ko/nope-xyz/");
    render(<NotFoundScreen standaloneMessages={notFoundMessages} />);
    const destinations = within(screen.getByTestId("not-found-destinations"));
    expect(destinations.getByRole("link", { name: ko.download.downloadSectionLabel }).getAttribute("href")).toMatch(/\/download\/?$/u);
    expect(destinations.getByRole("link", { name: ko.gatewayNav.guide }).getAttribute("href")).toMatch(/\/guide\/?$/u);
  });

  it("the error screen is Korean on a Korean path and home keeps the locale", () => {
    window.history.pushState({}, "", "/ko/library/");
    renderRouteError("abc123");
    expect(screen.getByRole("button", { name: ko.routeError.retry })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: ko.routeError.home }).getAttribute("href")).toMatch(/\/ko\/$/u);
    expect(screen.getByText("abc123")).toBeInTheDocument();
    expect(screen.getByText(ko.routeError.bodyWithId)).toBeInTheDocument();
  });

  it("without a digest the copy does not point at an error ID that is not there", () => {
    window.history.pushState({}, "", "/ko/library/");
    renderRouteError(undefined);
    expect(screen.getByText(ko.routeError.body)).toBeInTheDocument();
    expect(screen.queryByText(new RegExp(ko.routeError.errorId, "u"))).toBeNull();
  });

  it("the picked sets cover every message the screens and the gateway chrome read", () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      window.history.pushState({}, "", "/ko/nope-xyz/");
      render(<NotFoundScreen standaloneMessages={notFoundMessages} />);
      expect(screen.getByTestId("download-gnb")).toBeInTheDocument();
      renderRouteError("abc123");
      const missing = errors.mock.calls.filter((call) => /MISSING_MESSAGE/u.test(String(call[0])));
      expect(missing.map((call) => String(call[0]).slice(0, 160))).toEqual([]);
    } finally {
      errors.mockRestore();
    }
  });

  it("the picked message set carries only what the screens read", () => {
    // The full message files are ~836 KB.
    const size = JSON.stringify(notFoundMessages).length;
    expect(size).toBeLessThan(8_000);
    expect(Object.keys(notFoundMessages.ko.download as object)).toEqual(["downloadSectionLabel", "tabs"]);
  });
});
