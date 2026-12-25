import { act, fireEvent, render, screen } from "@testing-library/react";
import { waitFor } from "@/tests/helpers/wait-for";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import { Dialog } from "./dialog";

/**
 * The modality contract (trap, Escape, focus return, scroll lock, `aria-modal`) and the
 * canonical tokens (`docs/DECISIONS.md`). Class strings are asserted because they are token
 * references, not prose (`.claude/rules/documentation.md`).
 */

function Harness({ size, onCloseSpy }: { size?: "sm" | "md"; onCloseSpy?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" data-testid="opener" onClick={() => setOpen(true)}>
        open
      </button>
      <Dialog
        open={open}
        onClose={() => {
          onCloseSpy?.();
          setOpen(false);
        }}
        size={size}
        aria-label="시험 대화상자"
        testId="probe-dialog"
      >
        <button type="button" data-testid="inner-first">
          first
        </button>
        <button type="button" data-testid="inner-last">
          last
        </button>
      </Dialog>
    </div>
  );
}

function openDialog() {
  act(() => {
    fireEvent.click(screen.getByTestId("opener"));
  });
  return screen.getByRole("dialog");
}

describe("Dialog modality contract", () => {
  it("renders nothing while closed", () => {
    render(<Harness />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens in a body portal with role=dialog and aria-modal", () => {
    render(<Harness />);
    const dialog = openDialog();
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.getAttribute("aria-label")).toBe("시험 대화상자");
    // Portalled under body, not in the harness tree.
    expect(dialog.closest("[data-testid='opener']")).toBeNull();
    expect(document.body.contains(dialog)).toBe(true);
  });

  it("declares itself a transient sheet and carries the overlay spring marker", () => {
    render(<Harness />);
    const dialog = openDialog();
    expect(dialog.getAttribute("data-transient-surface")).toBe("sheet");
    expect(dialog.getAttribute("data-overlay-spring")).toBe("true");
  });

  it("uses the z ladder, scrim, width formula and elevation shadow tokens", () => {
    render(<Harness />);
    const dialog = openDialog();
    const scrim = dialog.parentElement as HTMLElement;
    expect(scrim.className).toContain("z-[var(--z-dialog)]");
    expect(scrim.className).toContain("bg-[color:var(--overlay-scrim)]");
    expect(scrim.className).toContain("fixed inset-0");
    expect(dialog.className).toContain("w-[min(var(--dialog-w-sm),calc(100vw-2rem))]");
    expect(dialog.className).toContain("shadow-[var(--shadow-elevation-3)]");
    expect(dialog.className).toContain("rounded-panel");
    expect(dialog.className).toContain("bg-[color:var(--color-panel)]");
    expect(dialog.className).toContain("border-[color:var(--color-divider)]");
  });

  it("uses the md width token when size=md", () => {
    render(<Harness size="md" />);
    const dialog = openDialog();
    expect(dialog.className).toContain("w-[min(var(--dialog-w-md),calc(100vw-2rem))]");
  });

  it("focuses the first focusable on open and returns focus to the opener on close", async () => {
    render(<Harness />);
    const opener = screen.getByTestId("opener");
    opener.focus();
    openDialog();
    await waitFor(() => {
      expect(document.activeElement?.getAttribute("data-testid")).toBe("inner-first");
    });
    act(() => {
      fireEvent.keyDown(window, { key: "Escape" });
    });
    await waitFor(() => {
      expect(document.activeElement).toBe(opener);
    });
  });

  it("stays open when the second press of the double click that opened it lands on the scrim", () => {
    render(<Harness />);
    const dialog = openDialog();
    fireEvent.click(dialog.parentElement as HTMLElement, { detail: 2 });
    expect(screen.queryByRole("dialog")).not.toBeNull();
  });

  it("stays open at a second quick press in the same place, though it counts as a click of its own, and closes at one elsewhere", () => {
    render(<Harness />);
    const opener = screen.getByTestId("opener");
    fireEvent.click(opener, { detail: 1, clientX: 300, clientY: 200 });
    const scrim = screen.getByRole("dialog").parentElement as HTMLElement;
    fireEvent.click(scrim, { detail: 1, clientX: 301, clientY: 200 });
    expect(scrim).not.toHaveAttribute("inert");
    fireEvent.click(scrim, { detail: 1, clientX: 8, clientY: 8 });
    expect(scrim).toHaveAttribute("inert");
  });

  it("closes on a scrim click but not on a click inside the panel", () => {
    let closed = 0;
    render(<Harness onCloseSpy={() => (closed += 1)} />);
    const dialog = openDialog();
    fireEvent.click(dialog);
    fireEvent.click(screen.getByTestId("inner-first"));
    expect(closed).toBe(0);
    fireEvent.click(dialog.parentElement as HTMLElement);
    expect(closed).toBe(1);
  });

  it("locks body scroll while open and releases it on close", async () => {
    render(<Harness />);
    openDialog();
    expect(document.body.style.overflow).toBe("hidden");
    act(() => {
      fireEvent.keyDown(window, { key: "Escape" });
    });
    await waitFor(() => {
      expect(document.body.style.overflow).not.toBe("hidden");
    });
  });
});
