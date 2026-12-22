import { act, fireEvent, render, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "@/messages/ko.json";
import { TooltipProvider } from "@/shared/ui/hints/tooltip";
import type { WorkaroundsChip } from "../../lib/workarounds/lens-marks";
import { TopologyWorkaroundsChip, useKeptWorkaroundsChip } from "./TopologyWorkaroundsChip";

const COUNTED: WorkaroundsChip = { kind: "count", count: 49, change: { direction: "up", amount: 3, since: "2026-10-25" }, fixesWaiting: 0 };

function Toolbar({ folder, chip }: { folder: string; chip: WorkaroundsChip | null }) {
  const shown = useKeptWorkaroundsChip(folder, chip);
  return shown ? <TopologyWorkaroundsChip chip={shown} open={false} onToggle={vi.fn()} /> : null;
}
const open = (folder: string, chip: WorkaroundsChip | null) => render(
  <IntlProvider locale="ko" messages={messages} timeZone="UTC"><TooltipProvider><Toolbar folder={folder} chip={chip} /></TooltipProvider></IntlProvider>,
);

describe("the workarounds chip", () => {
  it("keeps the last count of its folder while a new visit counts again, and only of its folder", () => {
    const first = open("/work/store", COUNTED);
    const words = screen.getByTestId("workarounds-chip").textContent;
    first.unmount();

    const back = open("/work/store", { kind: "counting", week: 1 });
    expect(screen.getByTestId("workarounds-chip")).toHaveTextContent(words!);
    back.unmount();

    open("/work/other", { kind: "counting", week: 1 });
    expect(screen.getByTestId("workarounds-chip")).toHaveAttribute("data-state", "counting");
  });

  it("forgets a count that came to nothing", () => {
    open("/work/store", COUNTED).unmount();
    open("/work/store", null).unmount();
    open("/work/store", { kind: "counting", week: 1 });
    expect(screen.getByTestId("workarounds-chip")).toHaveAttribute("data-state", "counting");
  });

  it("says what a workaround is on focus", async () => {
    open("/work/store", COUNTED);
    await act(async () => fireEvent.focus(screen.getByTestId("workarounds-chip")));
    expect(screen.getByRole("tooltip")).toHaveTextContent("우회 코드는 원인을 고치지 않고 문제를 미뤄 둔 코드예요.");
  });
});
