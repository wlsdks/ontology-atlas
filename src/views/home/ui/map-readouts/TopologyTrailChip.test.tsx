import { useRef, useState } from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { TooltipProvider } from "@/shared/ui/hints/tooltip";
import { TopologyTrailChip, VISITS_PANEL_ID } from "./TopologyTrailChip";

/** The View segment beside the chip, and the list the chip opens. */
function Toolbar() {
  const [open, setOpen] = useState(false);
  const viewRef = useRef<HTMLButtonElement | null>(null);
  return (
    <TooltipProvider>
      <button ref={viewRef} type="button" onClick={() => setOpen(true)}>보기</button>
      <TopologyTrailChip label="방문 기록 3" hint="연 순서대로" count={3} open={open} onToggle={() => setOpen(!open)} mapPanelOpen={open} viewSegmentRef={viewRef} />
      {open ? <div id={VISITS_PANEL_ID}><button type="button" onClick={() => setOpen(false)}>닫기</button></div> : null}
      <input aria-label="elsewhere" />
    </TooltipProvider>
  );
}

describe("the visits chip", () => {
  it("opens the list and closes it again", () => {
    render(<Toolbar />);
    const chip = screen.getByTestId("topology-trail-chip-trigger");
    fireEvent.click(chip);
    expect(chip).toHaveAttribute("aria-expanded", "true");
    expect(chip).toHaveAttribute("aria-controls", VISITS_PANEL_ID);
    fireEvent.click(chip);
    expect(chip).toHaveAttribute("aria-expanded", "false");
  });

  it("gives the keyboard to View where the chip has folded away, and leaves it with a field the person moved to", () => {
    render(<Toolbar />);
    const view = screen.getByRole("button", { name: "보기" });
    fireEvent.click(view);
    const close = screen.getByRole("button", { name: "닫기" });
    close.focus();
    // jsdom lays nothing out, so the chip has no width here, as when it has folded.
    fireEvent.click(close);
    expect(view).toHaveFocus();

    fireEvent.click(view);
    screen.getByLabelText("elsewhere").focus();
    fireEvent.click(screen.getByRole("button", { name: "닫기" }));
    expect(screen.getByLabelText("elsewhere")).toHaveFocus();
  });
});
