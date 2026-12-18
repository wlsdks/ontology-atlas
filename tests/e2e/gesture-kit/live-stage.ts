import type { Page } from "@playwright/test";

import { countWheels, installFrameRecorder, readFrame, waitForWheel } from "./frame-recorder";
import { openGestureInput } from "./gesture-input";
import { FRAME_MS, recordLead, recordUntilRest, type GestureStage } from "./gesture-stage";
import type { PoseReader } from "./map-pose";

/**
 * Records a gesture on the page's running clock, for a spec that measures the drawing work itself,
 * which a stopped clock reads as zero. One report is sent for each 60 Hz frame, or for each frame
 * drawn on a slower machine, so the rules that count frames hold on any display. The pose is read
 * between two frames, outside the work measured.
 */
export async function takeLiveStage(page: Page, readPose: PoseReader): Promise<Pick<GestureStage, "page" | "play">> {
  await installFrameRecorder(page);
  const input = await openGestureInput(page);
  const nextFrame = async () => {
    await page.evaluate(
      (leastMs) =>
        new Promise<void>((resolve) => {
          const host = window as unknown as { __liveFrameAt?: number };
          const onFrame = (now: number) => {
            if (now - (host.__liveFrameAt ?? -Infinity) < leastMs) requestAnimationFrame(onFrame);
            else {
              host.__liveFrameAt = now;
              resolve();
            }
          };
          requestAnimationFrame(onFrame);
        }),
      FRAME_MS * 0.75,
    );
    return readFrame(page, readPose);
  };
  return {
    page,
    play: async (trace, eachFrame) => {
      const frames = await recordLead(await readFrame(page, readPose), nextFrame);
      for (const event of trace) {
        const wheels = event.kind === "wheel" ? await countWheels(page) : 0;
        await input.send(event);
        if (event.kind === "wheel") await waitForWheel(page, wheels + 1);
        frames.push(await nextFrame());
        await eachFrame?.();
      }
      return recordUntilRest(frames, nextFrame, eachFrame);
    },
  };
}
