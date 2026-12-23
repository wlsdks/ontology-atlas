import { useRef, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { TopologyTrailChip, type TopologyTrailChipLabels, type TopologyTrailChipProps, type TrailOpener } from "./TopologyTrailChip";
import type { FootprintTrailEntry, TrailStepCaption } from "../../lib/trail/footprint-trail";

const LABELS: TopologyTrailChipLabels = {
  heading: "걸어온 길",
  currentLabel: "지금 여기",
  stepsAgoLabel: (count) => `${count}걸음 전`,
  rowAriaLabel: (title) => `${title}(으)로 이동`,
  copyLabel: "AI에게 이어서 맡기기",
  copyAriaLabel: "걸어온 길을 복사해 AI에게 이어서 맡기기",
  copyCopiedAriaLabel: "복사했어요",
  clearLabel: "지우기",
  clearConfirmLabel: "한 번 더 누르면 지워요",
  stepUnrelatedLabel: "직접 연결 없음",
};

const ENTRIES: FootprintTrailEntry[] = [
  { id: "domain:core", title: "Core", kind: "domain", slug: "domains/core" },
  { id: "capability:x", title: "Cap X", kind: "capability", slug: "capabilities/x" },
  { id: "element:y", title: "El Y", kind: "element", slug: "elements/y" },
];

/** The oldest has no predecessor, then a reason, then a bare type. */
const STEP_CAPTIONS: (TrailStepCaption | null)[] = [
  null,
  { relationLabel: "포함", reason: "Core 는 이 능력을 품는다" },
  { relationLabel: "의존", reason: null },
];

type ChipProps = Omit<TopologyTrailChipProps, "opener" | "onOpenerChange" | "viewSegmentRef">;

/** The toolbar's part in it: which control opened the list, and the View segment beside the chip. */
function Toolbar(props: ChipProps) {
  const [opener, setOpener] = useState<TrailOpener | null>(null);
  const viewRef = useRef<HTMLButtonElement | null>(null);
  return (
    <div data-popover-boundary="free-map">
      <button ref={viewRef} type="button" onClick={() => setOpener("view")}>보기</button>
      <TopologyTrailChip {...props} opener={opener} onOpenerChange={setOpener} viewSegmentRef={viewRef} />
    </div>
  );
}

function renderChip(overrides: Partial<ChipProps> = {}) {
  const props = {
    label: "걸어온 길 · 3",
    hint: "연 순서대로",
    entries: ENTRIES,
    stepCaptions: STEP_CAPTIONS,
    currentId: "element:y",
    labels: LABELS,
    onFocusEntry: vi.fn(),
    onCopyPacket: vi.fn(),
    copied: false,
    onClear: vi.fn(),
    ...overrides,
  };
  const view = render(<Toolbar {...props} />);
  return { ...props, unmount: view.unmount };
}

describe("TopologyTrailChip walked-trail chip", () => {
  it("copy takes one press and clear takes two, so one slip does not lose the walk", () => {
    const props = renderChip();
    fireEvent.click(screen.getByTestId("topology-trail-chip-trigger"));
    fireEvent.click(screen.getByTestId("topology-trail-copy-packet"));
    expect(props.onCopyPacket).toHaveBeenCalledTimes(1);

    const footer = screen.getByTestId("topology-trail-clear-footer");
    fireEvent.click(footer);
    expect(props.onClear, "the first press cleared immediately").not.toHaveBeenCalled();
    expect(footer).toHaveTextContent("한 번 더 누르면 지워요");
    fireEvent.click(footer);
    expect(props.onClear).toHaveBeenCalledTimes(1);
  });

  it("opens from the View menu too, and Escape gives focus back to where it was opened", () => {
    renderChip();
    const view = screen.getByRole("button", { name: "보기" });
    fireEvent.click(view);
    expect(screen.getAllByTestId("topology-trail-row")).toHaveLength(3);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.getByTestId("topology-trail-chip-trigger")).toHaveAttribute("aria-expanded", "false");
    expect(view).toHaveFocus();
  });

  it("closes when the View segment it hangs from is pressed, so its menu never opens over the trail", () => {
    renderChip();
    const view = screen.getByRole("button", { name: "보기" });
    fireEvent.click(view);
    expect(screen.getAllByTestId("topology-trail-row")).toHaveLength(3);
    fireEvent.mouseDown(view);
    expect(screen.getByTestId("topology-trail-chip-trigger")).toHaveAttribute("aria-expanded", "false");
  });

  it("counts every row in steps, from where the person stands", () => {
    const { unmount } = renderChip();
    const said = () => screen.getAllByTestId("topology-trail-step-label").map((label) => label.textContent);
    fireEvent.click(screen.getByTestId("topology-trail-chip-trigger"));
    expect(said()).toEqual(["지금 여기", "1걸음 전", "2걸음 전"]);
    unmount();
    renderChip({ currentId: null });
    fireEvent.click(screen.getByTestId("topology-trail-chip-trigger"));
    expect(said()).toEqual(["1걸음 전", "2걸음 전", "3걸음 전"]);
  });

  describe("walked-trail lens: an open popover is the lens", () => {
    it("unmounting while open turns the lens off so the map does not stay dimmed", () => {
      const onLensChange = vi.fn();
      const { unmount } = renderChip({ onLensChange });
      fireEvent.click(screen.getByTestId("topology-trail-chip-trigger"));
      expect(onLensChange).toHaveBeenLastCalledWith(true);
      unmount();
      expect(onLensChange).toHaveBeenLastCalledWith(false);
    });
  });
});
