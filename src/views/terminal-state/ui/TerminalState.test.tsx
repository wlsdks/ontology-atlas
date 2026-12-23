import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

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

  it("in the app, the button that says Map opens the map, not the gateway", () => {
    shell.desktop = true;
    render(<NotFoundScreen standaloneMessages={notFoundMessages} />);
    expect(screen.getByTestId("not-found-map")).toHaveAttribute("href", "/topology/");
  });
});
