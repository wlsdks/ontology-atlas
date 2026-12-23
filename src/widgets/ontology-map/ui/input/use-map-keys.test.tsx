import { useRef } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useMapKeys } from "./use-map-keys";

function MapScreen({ onKey, blocked = false, hidden = false }: { onKey: (key: string) => void; blocked?: boolean; hidden?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  useMapKeys(canvasRef, blocked, (event) => onKey(event.key));
  return (
    <>
      <div inert={hidden}><canvas ref={canvasRef} data-testid="canvas" tabIndex={0} /></div>
      <button type="button">Fit</button>
      <input aria-label="Find" />
      <ul role="tree"><li role="treeitem" aria-selected={false} tabIndex={0}>Orders</li></ul>
      <div role="tablist"><button type="button" role="tab" onKeyDown={(event) => event.preventDefault()}>Flat</button></div>
      <div role="menu"><button type="button" role="menuitem">View</button></div>
    </>
  );
}

const KEYS = ["0", "+", "-", "ArrowLeft"];
const pressAll = (target: Element) => KEYS.forEach((key) => fireEvent.keyDown(target, { key }));

describe("the map's keys", () => {
  it("work with the focus on the page or on a button that has no use for them", () => {
    const onKey = vi.fn();
    render(<MapScreen onKey={onKey} />);
    pressAll(document.body);
    pressAll(screen.getByRole("button", { name: "Fit" }));
    expect(onKey.mock.calls.flat()).toEqual([...KEYS, ...KEYS]);
  });

  it("stay with a field, a list, a menu or a tab that has the focus, and with the canvas's own handler", () => {
    const onKey = vi.fn();
    render(<MapScreen onKey={onKey} />);
    for (const target of [screen.getByLabelText("Find"), screen.getByRole("treeitem"), screen.getByRole("menuitem"), screen.getByRole("tab"), screen.getByTestId("canvas")]) pressAll(target);
    expect(onKey).not.toHaveBeenCalled();
  });

  it("wait while the map is not the screen or a card over it owns the keyboard, and leave command keys alone", () => {
    const onKey = vi.fn();
    const { rerender } = render(<MapScreen onKey={onKey} blocked />);
    pressAll(document.body);
    rerender(<MapScreen onKey={onKey} hidden />);
    pressAll(document.body);
    rerender(<MapScreen onKey={onKey} />);
    fireEvent.keyDown(document.body, { key: "0", metaKey: true });
    fireEvent.keyDown(document.body, { key: "a" });
    expect(onKey).not.toHaveBeenCalled();
  });
});
