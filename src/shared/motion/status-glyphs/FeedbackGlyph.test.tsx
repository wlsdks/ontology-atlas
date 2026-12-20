import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CompactCopyButton } from "@/shared/ui/controls/compact-copy-button";

describe("CompactCopyButton feedback", () => {
  const base = { label: "Copy", ariaLabel: "Copy example", onClick: () => {} };

  it("announces the changed label, and nothing while idle", () => {
    const { rerender } = render(<CompactCopyButton {...base} copied={false} />);
    expect(screen.getByRole("status").textContent).toBe("");
    rerender(<CompactCopyButton {...base} copied label="Copied" />);
    expect(screen.getByRole("status").textContent).toBe("Copied");
  });

  it("announces the changed accessible name when the label stays", () => {
    const { rerender } = render(<CompactCopyButton {...base} copied={false} />);
    rerender(<CompactCopyButton {...base} copied ariaLabel="Example copied" />);
    expect(screen.getByRole("status").textContent).toBe("Example copied");
  });
});
