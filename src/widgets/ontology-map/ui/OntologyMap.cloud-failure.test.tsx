import { act, fireEvent, render, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { expect, it, vi } from "vitest";

import en from "../../../../messages/en.json";
import { OntologyMap } from "./OntologyMap";

const loop = vi.hoisted(() => ({ useTopologyLoop: vi.fn() }));
vi.mock("./loop/use-topology-loop", () => loop);

it("shows the arrange notice for a cloud Rust did not give, until the reader asks again", () => {
  const noop = () => {};
  loop.useTopologyLoop.mockReturnValue({
    canvasRef: { current: null }, containerRef: { current: null }, readLayoutMarks: noop, handlePointerDown: noop, handlePointerMove: noop,
    handlePointerUp: noop, handlePointerCancel: noop, handlePointerLeave: noop, handleContextMenu: noop, handleKeyDown: noop,
  });
  render(
    <IntlProvider locale="en" messages={en} timeZone="UTC">
      <OntologyMap nodes={[]} edges={[]} focus={{ selectedSlug: null }} fitViewToken={0} relayoutToken={0} view3d />
    </IntlProvider>,
  );
  expect(screen.queryByTestId("map-arrange-failed")).toBeNull();
  const { onCloudFailureChange } = loop.useTopologyLoop.mock.lastCall![0];
  const arrangeAgain = vi.fn(() => onCloudFailureChange(null));
  act(() => onCloudFailureChange({ code: "cancelled", arrangeAgain }));
  expect(screen.getByTestId("map-arrange-failed")).toHaveAttribute("data-code", "cancelled");
  fireEvent.click(screen.getByTestId("map-arrange-again"));
  expect(arrangeAgain).toHaveBeenCalledTimes(1);
  expect(screen.queryByTestId("map-arrange-failed")).toBeNull();
});
