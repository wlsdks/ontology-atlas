import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { TopologyTrailChip, type TopologyTrailChipLabels } from "./TopologyTrailChip";
import type { FootprintTrailEntry, TrailStepCaption } from "../../lib/trail/footprint-trail";

const LABELS: TopologyTrailChipLabels = {
  heading: "걸어온 길",
  triggerAriaLabel: "걸어온 길 열기",
  currentLabel: "지금 여기",
  justNowLabel: "방금 전",
  stepsAgoLabel: (count) => `${count}걸음 전`,
  rowAriaLabel: (title) => `${title}(으)로 이동`,
  copyLabel: "AI에게 이어서 맡기기",
  copyAriaLabel: "걸어온 길을 복사해 AI에게 이어서 맡기기",
  copyCopiedAriaLabel: "복사했어요",
  clearLabel: "지우기",
  clearConfirmLabel: "한 번 더 누르면 지워요",
  clearAriaLabel: "걸어온 길 지우기",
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

function renderChip(overrides: Partial<React.ComponentProps<typeof TopologyTrailChip>> = {}) {
  const props = {
    label: "걸어온 길 · 3",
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
  const view = render(<TopologyTrailChip {...props} />);
  return {
    ...props,
    unmount: view.unmount,
    rerenderWith: (next: Partial<React.ComponentProps<typeof TopologyTrailChip>>) =>
      view.rerender(<TopologyTrailChip {...props} {...next} />),
  };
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
