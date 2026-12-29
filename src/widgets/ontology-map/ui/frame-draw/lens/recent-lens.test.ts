import { describe, expect, it } from "vitest";

import { RECENT_SPOTLIGHT_REVEAL_MAX, spotlightRevealsHidden } from "../../../model/visibility/tier-visibility";
import type { FrameInputs } from "../frame-begin";
import { lensDialInput } from "./lens-frame";

const RESTING_INK = 0.2;

function frameWithChanges(count: number): FrameInputs {
  const spotlightIds = new Set(Array.from({ length: count }, (_, index) => `changed-${index}`));
  return {
    dial: null, hoveredNodeId: "pointed", spotlightIds, recentSpotlightActive: true,
    spotlightRevealActive: spotlightRevealsHidden("recent", count),
    spotlightSink: (isLit: boolean) => (isLit ? 1 : RESTING_INK),
  } as unknown as FrameInputs;
}

describe("the recent-changes lens on the Flat graph's own frame", () => {
  it("sinks what did not change when the changes are too many to reveal", () => {
    const { lensInk, lensDim } = lensDialInput(frameWithChanges(RECENT_SPOTLIGHT_REVEAL_MAX + 1));
    expect(["changed-0", "pointed", "older"].map((id) => lensInk?.(id))).toEqual([1, 1, RESTING_INK]);
    expect(lensDim).toBe(RESTING_INK);
  });

  it("leaves the frame alone when the map's own passes reveal the few", () => {
    expect(lensDialInput(frameWithChanges(RECENT_SPOTLIGHT_REVEAL_MAX)).lensInk).toBeUndefined();
  });
});
