import { beforeEach, describe, expect, it } from "vitest";

import { bowPastHubs, type HubBlock } from "../line-bow";
import { BOW_WORK, LineBows } from "./line-bows";

const worked = { gaps: 0, bows: 0 };
const counted: typeof BOW_WORK = {
  gap: (...asked) => { worked.gaps += 1; return BOW_WORK.gap(...asked); },
  bow: (...asked) => { worked.bows += 1; return BOW_WORK.bow(...asked); },
};
const BOW = 0.1;
const block = (id: string, x: number, y: number): HubBlock => ({ id, at: { x, y }, halfWidthPx: 40, upPx: 40, downPx: 20 });

describe("the bows a frame keeps", () => {
  const lines = Array.from({ length: 20 }, (_, k) => ({ key: `l${k}`, from: { x: 0, y: k * 30 }, to: { x: 900, y: 600 - k * 30 } }));
  let hubs: HubBlock[] = [];
  let bows = new LineBows(counted);
  /** One frame seen `pan` px aside, `scale` times as large; every bow must be the one worked out alone. */
  const frame = (pan = 0, scale = 1) => {
    const place = ({ x, y }: { x: number; y: number }) => ({ x: x * scale + pan, y: y * scale - pan });
    const seen = hubs.map((hub) => ({ ...hub, at: place(hub.at) }));
    bows.see(seen, BOW, 1 / scale);
    const before = { ...worked };
    const drawn = lines.map(({ key, from, to }) => bows.of(key, place(from), place(to)));
    const cost = [worked.gaps - before.gaps, worked.bows - before.bows];
    expect(drawn).toEqual(lines.map(({ from, to }) => expect.closeTo(bowPastHubs(place(from), place(to), 1, seen, BOW, 1 / scale), 9)));
    return cost;
  };

  beforeEach(() => {
    hubs = Array.from({ length: 30 }, (_, k) => block(String(k), 30 * k, (k * 97) % 600));
    bows = new LineBows(counted);
  });

  const all = lines.length;

  it("works none out again while the camera stands or pans", () => {
    expect(frame()).toEqual([all, all]);
    expect([frame(), frame(12.3), frame(-4001.7)]).toEqual([[0, 0], [0, 0], [0, 0]]);
  });

  it("works none out again for the rounding a wide map leaves in a place", () => {
    frame();
    hubs[7]!.at = { x: hubs[7]!.at.x + 2e-5, y: hubs[7]!.at.y - 2e-5 };
    bows.see(hubs, BOW, 1);
    const before = { ...worked };
    for (const { key, from, to } of lines) bows.of(key, { x: from.x - 1e-5, y: from.y }, to);
    expect(worked).toEqual(before);
  });

  it("keeps the gap each line runs through while the camera zooms", () => {
    frame();
    expect([frame(0, 1.2), frame(30, 4), frame()]).toEqual([[0, all], [0, all], [0, all]]);
  });

  it("works them out again when a project's place or its name changes, and only the line that moved when one does", () => {
    frame();
    hubs[7]!.at = { x: 450, y: 300 };
    expect(frame()).toEqual([all, all]);
    hubs[7]!.halfWidthPx = 90;
    expect(frame()).toEqual([all, all]);
    lines[3]!.to = { x: 880, y: 90 };
    expect(frame()).toEqual([1, 1]);
  });
});
