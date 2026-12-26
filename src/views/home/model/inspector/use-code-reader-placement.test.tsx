import { render, screen } from "@testing-library/react";
import { useRef } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import { useCodeReaderPlacement } from "./use-code-reader-placement";

const PANEL_PX = 352;
const WINDOW_LESS_RAIL_PX = 1216;

const stands = (left: number, width: number) => (element: HTMLElement | null) => {
  if (element) element.getBoundingClientRect = () => new DOMRect(left, 0, width, 800);
};

function MapWithReader({ talkRoomPx, needsRoom }: { talkRoomPx: number; needsRoom: () => void }) {
  const positionerRef = useRef<HTMLDivElement | null>(null);
  const placement = useCodeReaderPlacement(true, positionerRef, () => PANEL_PX, needsRoom);
  const slotPx = WINDOW_LESS_RAIL_PX - talkRoomPx;
  return (
    <>
      <div data-testid="topology-map-surface" ref={stands(64, slotPx)} />
      <div ref={(element) => { positionerRef.current = element; stands(64 + slotPx - 24 - PANEL_PX, PANEL_PX)(element); }} />
      <div data-talk-room="" ref={stands(64 + slotPx, talkRoomPx)} />
      <output>{placement?.widthPx}</output>
    </>
  );
}

beforeEach(() => { vi.stubGlobal("innerWidth", 1280); });

it("asks for the talk's room while the panel's own code is still on its way", () => {
  const needsRoom = vi.fn();
  render(<MapWithReader talkRoomPx={520} needsRoom={needsRoom} />);
  expect(needsRoom).toHaveBeenCalled();
  expect(screen.getByRole("status").textContent).toBe("640");
});

it("asks for nothing when the talk is hidden", () => {
  const needsRoom = vi.fn();
  render(<MapWithReader talkRoomPx={0} needsRoom={needsRoom} />);
  expect(needsRoom).not.toHaveBeenCalled();
});
