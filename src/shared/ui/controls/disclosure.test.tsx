import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Disclosure } from "./disclosure";

describe("Disclosure", () => {
  it("makes closing content inert in the same commit", () => {
    render(<Disclosure summary="Provenance" summaryTestId="toggle" open><p>Body</p></Disclosure>);
    const toggle = screen.getByTestId("toggle");
    act(() => fireEvent.click(toggle));
    const box = document.getElementById(toggle.getAttribute("aria-controls") ?? "");
    expect(box?.getAttribute("data-state")).toBe("closed");
    expect(box?.hasAttribute("inert")).toBe(true);
  });

  it.each([false, true])("exposes and reverses the labelled state (animated: %s)", (animated) => {
    render(<Disclosure summary="Reading scope" animated={animated}><p>Scope details</p></Disclosure>);
    const toggle = screen.getByRole("button", { name: "Reading scope", expanded: false });
    expect(toggle.querySelector("svg")?.closest('[aria-hidden="true"]')).toBeTruthy();
    fireEvent.click(toggle);
    expect(screen.getByRole("button", { name: "Reading scope", expanded: true })).toBe(toggle);
    expect(screen.getByText("Scope details")).toBeTruthy();
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(document.getElementById(toggle.getAttribute("aria-controls") ?? "")?.hasAttribute("inert")).toBe(true);
  });
});
