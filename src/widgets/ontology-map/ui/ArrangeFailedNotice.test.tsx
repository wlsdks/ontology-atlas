import { fireEvent, render, screen } from "@testing-library/react";
import { useRef, useState } from "react";
import { IntlProvider } from "use-intl";
import { describe, expect, it } from "vitest";

import en from "../../../../messages/en.json";
import { MAP_CANVAS_SURFACE_ROLE } from "@/shared/lib/map-canvas/focus-map-canvas";
import { ArrangeFailedNotice } from "./ArrangeFailedNotice";

/** The map's canvas and the notice over it, which Arrange again takes away as the map does. */
function MapWithNotice() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(true);
  return (
    <IntlProvider locale="en" messages={en} timeZone="UTC">
      <canvas ref={canvasRef} data-surface-role={MAP_CANVAS_SURFACE_ROLE} tabIndex={0} aria-label="Map" />
      {failed ? <ArrangeFailedNotice code="layout-failed" onArrangeAgain={() => setFailed(false)} canvasRef={canvasRef} /> : null}
    </IntlProvider>
  );
}

describe("ArrangeFailedNotice", () => {
  it("hands focus to the map when Arrange again takes the notice away", () => {
    render(<MapWithNotice />);
    const again = screen.getByRole("button", { name: "Arrange again" });
    again.focus();
    fireEvent.click(again);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Map")).toHaveFocus();
  });
});
