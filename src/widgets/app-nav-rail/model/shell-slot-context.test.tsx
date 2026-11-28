import { render, screen } from "@testing-library/react";
import { useMemo, type ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { textOfAddress } from "@/shared/lib/navigation/app-address";
import {
  NavRailShellProvider,
  useNavRailContextAddresses,
  useNavRailShellValue,
} from "./shell-slot-context";

/** Callers must stabilise the addresses with useMemo; a fresh literal every render loops the effect. */
function Registrar({ docsSlug }: { docsSlug?: string }) {
  const addresses = useMemo(
    () => (docsSlug ? { docs: { to: "/$locale/docs/" as const, search: { slug: docsSlug } } } : null),
    [docsSlug],
  );
  useNavRailContextAddresses(addresses);
  return null;
}

function RailValueProbe() {
  const { contextAddresses } = useNavRailShellValue();
  return <span data-testid="probe">{contextAddresses?.docs ? textOfAddress(contextAddresses.docs) : "none"}</span>;
}

describe("NavRailShellProvider contextAddresses", () => {
  it("starts with no contextAddresses registered", () => {
    render(
      <NavRailShellProvider>
        <RailValueProbe />
      </NavRailShellProvider>,
    );
    expect(screen.getByTestId("probe")).toHaveTextContent("none");
  });

  it("exposes the registered docs address to the rail", () => {
    render(
      <NavRailShellProvider>
        <Registrar docsSlug="capabilities/mcp-server" />
        <RailValueProbe />
      </NavRailShellProvider>,
    );
    expect(screen.getByTestId("probe")).toHaveTextContent(
      "/docs/?slug=capabilities%2Fmcp-server",
    );
  });

  it("clears the contextAddresses when the registering page unmounts, without unmounting the rail itself", () => {
    // The rail lives in the layout and only the page unmounts on a route change.
    function Tree({ showRegistrar }: { showRegistrar: boolean }): ReactNode {
      return (
        <NavRailShellProvider>
          {showRegistrar ? (
            <Registrar docsSlug="capabilities/mcp-server" />
          ) : null}
          <RailValueProbe />
        </NavRailShellProvider>
      );
    }

    const { rerender } = render(<Tree showRegistrar />);
    expect(screen.getByTestId("probe")).toHaveTextContent(
      "/docs/?slug=capabilities%2Fmcp-server",
    );

    rerender(<Tree showRegistrar={false} />);
    expect(screen.getByTestId("probe")).toHaveTextContent("none");
  });
});
