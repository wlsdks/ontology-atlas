import { act, fireEvent, render, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/ko.json";
import { TooltipProvider } from "@/shared/ui/hints/tooltip";
import type { FootprintTrailEntry } from "../../lib/trail/footprint-trail";
import { VisitsPanel, type VisitsPanelProps } from "./VisitsPanel";

const NOW = Date.UTC(2026, 11, 30, 9);
const MINUTE = 60_000;
const entry = (id: string, step: number, minutesAgo: number, more: Partial<FootprintTrailEntry> = {}): FootprintTrailEntry => ({
  id, title: id, kind: "capability", slug: `capabilities/${id}`, step, at: NOW - minutesAgo * MINUTE, domain: "주문", joinsPrevious: false, ...more,
});
const ENTRIES = [entry("cart", 1, 12), entry("pay", 3, 4, { joinsPrevious: true }), entry("refund", 4, 0)];

function renderPanel(overrides: Partial<VisitsPanelProps> = {}) {
  vi.useFakeTimers({ now: NOW });
  const props: VisitsPanelProps = {
    open: true, entries: ENTRIES, currentId: "refund", copied: false,
    onGo: vi.fn(), onClose: vi.fn(), onPutInChat: vi.fn(), onCopy: vi.fn(), onClear: vi.fn(), onLensChange: vi.fn(), onHoverEntry: vi.fn(), ...overrides,
  };
  const view = render(<IntlProvider locale="ko" messages={messages} timeZone="UTC"><TooltipProvider><VisitsPanel {...props} /></TooltipProvider></IntlProvider>);
  return { props, view };
}
const text = (testId: string) => screen.getAllByTestId(testId).map(({ textContent }) => textContent);
afterEach(() => vi.useRealTimers());

describe("the list of visits", () => {
  it("shows the newest first with the map's numbers and when each was opened, and the times go on", () => {
    renderPanel();
    expect(text("topology-trail-step")).toEqual(["4", "3", "1"]);
    expect(text("topology-trail-when")).toEqual(["지금 여기", "4분 전", "12분 전"]);
    act(() => vi.advanceTimersByTime(MINUTE));
    expect(text("topology-trail-when")).toEqual(["지금 여기", "5분 전", "13분 전"]);
  });

  it("joins two numbers only where the walk crossed a relation", () => {
    renderPanel();
    const joined = screen.getAllByTestId("topology-trail-link").map((link) => link.closest("li")!.textContent);
    expect(joined).toHaveLength(1);
    expect(joined[0]).toContain("pay");
  });

  it("clears on the second press alone, and forgets a first one left standing", () => {
    const { props } = renderPanel();
    const clear = screen.getByTestId("topology-trail-clear-footer");
    fireEvent.click(clear);
    expect(props.onClear).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(4000));
    fireEvent.click(clear);
    expect(props.onClear).not.toHaveBeenCalled();
    fireEvent.click(clear);
    expect(props.onClear).toHaveBeenCalledOnce();
  });

  it("lights the map while it is open and lets it go when the page goes", () => {
    const { props, view } = renderPanel();
    expect(props.onLensChange).toHaveBeenLastCalledWith(true);
    view.unmount();
    expect(props.onLensChange).toHaveBeenLastCalledWith(false);
  });

  it("offers the chat only where an agent can be asked", () => {
    renderPanel({ onPutInChat: undefined });
    expect(screen.queryByTestId("topology-visits-to-chat")).toBeNull();
    expect(screen.getByTestId("topology-trail-copy-packet")).toBeInTheDocument();
  });
});
