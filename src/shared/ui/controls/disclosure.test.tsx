import { useLayoutEffect } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Disclosure } from "./disclosure";
import { RowDisclosure } from "./row-disclosure";

describe("Disclosure", () => {
  it("makes closing content inert in the same commit", () => {
    const commits: [open: boolean, inert: boolean | undefined][] = [];
    // A parent's layout effect runs after each commit and before any effect could correct it.
    function Row({ open }: { open: boolean }) {
      useLayoutEffect(() => {
        commits.push([open, document.getElementById("row")?.hasAttribute("inert")]);
      });
      return <RowDisclosure id="row" open={open}><p>Body</p></RowDisclosure>;
    }
    const { rerender } = render(<Row open />);
    rerender(<Row open={false} />);
    expect(commits).toEqual([[true, false], [false, true]]);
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
