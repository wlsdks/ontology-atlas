import { createEvent, fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { useSelectAllStays } from "./use-select-all-stays";

function Page() {
  useSelectAllStays();
  return (
    <main>
      <button type="button">press</button>
      <article>
        <h1>Title</h1>
        <p>One</p>
      </article>
    </main>
  );
}

const start = (target: Element) => {
  const event = createEvent("selectstart", target, { bubbles: true, cancelable: true });
  fireEvent(target, event);
  return event.defaultPrevented;
};
const pressIn = (element: Element) => window.getSelection()!.collapse(element.firstChild, 0);

it("takes nothing of the app's own page", () => {
  render(<Page />);
  pressIn(screen.getByRole("button"));
  expect(start(document.body)).toBe(true);
  expect(String(window.getSelection())).toBe("");
});

it("takes the whole text the person pressed in, without what stands round it", () => {
  render(<Page />);
  pressIn(screen.getByText("One"));
  start(document.body);
  expect(String(window.getSelection()).replace(/\s/g, "")).toBe("TitleOne");
});

it("leaves a drag over the text alone", () => {
  render(<Page />);
  expect(start(screen.getByText("One"))).toBe(false);
});
