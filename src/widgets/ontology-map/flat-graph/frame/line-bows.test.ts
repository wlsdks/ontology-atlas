import { beforeEach, describe, expect, it } from "vitest";

import { bowPastHubs, type HubBlock } from "../line-bow";
import { LineBows } from "./line-bows";

let worked = 0;
const counted: typeof bowPastHubs = (...asked) => {
  worked += 1;
  return bowPastHubs(...asked);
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
    const before = worked;
    const drawn = lines.map(({ key, from, to }) => bows.of(key, place(from), place(to)));
    const cost = worked - before;
    expect(drawn).toEqual(lines.map(({ from, to }) => expect.closeTo(bowPastHubs(place(from), place(to), 1, seen, BOW, 1 / scale), 9)));
    return cost;
  };

  beforeEach(() => {
    hubs = Array.from({ length: 30 }, (_, k) => block(String(k), 30 * k, (k * 97) % 600));
    bows = new LineBows(counted);
  });

  it("works none out again while the camera stands or pans", () => {
    expect(frame()).toBe(lines.length);
    expect([frame(), frame(12.3), frame(-4001.7)]).toEqual([0, 0, 0]);
  });

  it("works them out again when the zoom, a project's place or its name changes, and only the line that moved when one does", () => {
    frame();
    expect(frame(0, 1.2)).toBe(lines.length);
    expect(frame()).toBe(lines.length);
    hubs[7]!.at = { x: 450, y: 300 };
    expect(frame()).toBe(lines.length);
    hubs[7]!.halfWidthPx = 90;
    expect(frame()).toBe(lines.length);
    lines[3]!.to = { x: 880, y: 90 };
    expect(frame()).toBe(1);
  });
});
