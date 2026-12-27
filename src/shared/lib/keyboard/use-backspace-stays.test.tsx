import { createEvent, fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { useBackspaceStays } from "./use-backspace-stays";

function Page() {
  useBackspaceStays();
  return (
    <main>
      <button type="button">press</button>
      <input aria-label="line" />
      <input aria-label="tick" type="checkbox" />
      <textarea aria-label="message" />
      <textarea aria-label="sent" readOnly />
    </main>
  );
}

const isKept = (target: Element, key = "Backspace") => {
  const press = createEvent.keyDown(target, { key });
  fireEvent(target, press);
  return press.defaultPrevented;
};

it("keeps the screen on a Backspace that no field takes", () => {
  render(<Page />);
  const outside = [document.body, screen.getByRole("button"), screen.getByLabelText("tick"), screen.getByLabelText("sent")];
  expect(outside.map((target) => isKept(target))).toEqual([true, true, true, true]);
});

it("leaves a Backspace in a field, and every other key, alone", () => {
  render(<Page />);
  expect([isKept(screen.getByLabelText("line")), isKept(screen.getByLabelText("message")), isKept(document.body, "a")]).toEqual([
    false,
    false,
    false,
  ]);
});
