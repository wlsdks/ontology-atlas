import { describe, expect, it } from 'vitest';

import { flightPositions, flightStretches, panelMoveMs, planFlight } from './flight';

const seat = { x: 1035, y: 106 };
const railFoot = { x: 32, y: 816 };
const open = (from = railFoot, to = seat, size: 32 | 64 | 128 = 64) => planFlight({ from, to, size, end: 'seat' });
const hide = (from = seat, to = railFoot, size: 32 | 64 | 128 = 64) =>
  planFlight({ from, to, size, end: 'place', leavesSeat: true });
const cellsOf = (flight: ReturnType<typeof open>) => flightStretches(flight).map(({ clip, cell }) => `${clip}:${cell}`);

describe('the flight', () => {
  it.each([
    [{ x: 32, y: 636 }, { x: 647, y: 106 }, 289, 260, 314],
    [railFoot, seat, 412, 332, 437],
  ])('takes the sheet’s times between %o and %o', (place, end, openMs, panelMs, hideMs) => {
    expect(Math.round(open(place, end).durationMs)).toBe(openMs);
    expect(Math.round(panelMoveMs(open(place, end), 'seat'))).toBe(panelMs);
    expect(Math.round(hide(end, place).durationMs)).toBe(hideMs);
    expect(panelMoveMs(hide(end, place), 'place')).toBe(260);
  });

  it('starts and ends on whole pixels, at the two places', () => {
    const positions = flightPositions(open({ x: 32.4, y: 815.6 }));
    expect(positions[0]).toEqual({ offset: 0, point: { x: 32, y: 816 } });
    expect(positions.at(-1)).toEqual({ offset: 1, point: seat });
  });

  it('never steps farther than the glide is long in one frame', () => {
    for (const flight of [open(), hide()]) {
      for (let ms = 0; ms < flight.durationMs; ms += 1) {
        const from = flight.pointAt(ms);
        const to = flight.pointAt(ms + 1000 / 60);
        expect(Math.hypot(to.x - from.x, to.y - from.y)).toBeLessThan(57);
      }
    }
  });

  it('slows evenly to a stop in its last 100 ms', () => {
    const flight = open();
    const speedBefore = (left: number) => Math.hypot(
      flight.pointAt(flight.durationMs - left).x - flight.pointAt(flight.durationMs - left + 1).x,
      flight.pointAt(flight.durationMs - left).y - flight.pointAt(flight.durationMs - left + 1).y,
    );
    expect(speedBefore(150)).toBeCloseTo(3.4, 1);
    expect(speedBefore(50)).toBeCloseTo(1.7, 1);
    expect(speedBefore(1)).toBeLessThan(0.1);
  });

  it('is one straight step between a page’s bar and the panel’s head, after the panel on its way in', () => {
    const down = open({ x: 1035, y: 44 });
    expect(cellsOf(down)).toEqual(['blink:0']);
    expect([down.pointAt(60).y, down.pointAt(240).y, down.durationMs, panelMoveMs(down, 'seat')]).toEqual([44, 106, 240, 260]);
    expect(down.pointAt(150).x).toBe(1035);
    expect(hide(seat, { x: 1035, y: 44 }).durationMs).toBe(180);
  });

  it('is drawn whole up to 1,600 px and leaves out the middle beyond', () => {
    expect(open({ x: 32, y: 1000 }, { x: 1251, y: 106 }).leavesOutTheMiddle).toBe(false);
    const far = open({ x: 32, y: 1216 }, { x: 1923, y: 106 });
    expect(far.leavesOutTheMiddle).toBe(true);
    expect(far.pointAt(33).x).toBeLessThan(200);
    const next = far.pointAt(35);
    expect(Math.hypot(1923 - next.x, 106 - next.y)).toBeLessThan(1001);
    expect(Math.round(far.durationMs)).toBe(378);
  });

  it('turns round from the point he is drawn at', () => {
    const halfway = open().pointAt(200);
    const back = planFlight({ from: halfway, to: railFoot, size: 64, end: 'place' });
    expect(back.pointAt(0)).toEqual(halfway);
    expect(back.cellAt(0)).toMatchObject({ clip: 'glide', flipped: true });
  });

  it('opens with two starting cells, then strokes, then faces the person and rests', () => {
    const cells = cellsOf(open());
    expect(cells.slice(0, 5)).toEqual(['glide:2', 'glide:4', 'glide:6', 'glide:7', 'glide:5']);
    expect(cells.slice(-2)).toEqual(['galumph-left:3', 'blink:0']);
  });

  it('hides facing the person first and lands in the two landing cells', () => {
    const cells = cellsOf(hide());
    expect(cells[0]).toBe('galumph-left:3');
    expect(cells.slice(-2)).toEqual(['glide:18', 'glide:19']);
  });

  it('flips only to the left, and never the cells that face the person', () => {
    expect(flightStretches(open()).some((stretch) => stretch.flipped)).toBe(false);
    for (const stretch of flightStretches(hide())) expect(stretch.flipped).toBe(stretch.clip === 'glide');
  });

  it('flies the large seal large near his place only, and the small one in the middle size', () => {
    const large = open(railFoot, seat, 128);
    expect(large.cellAt(20).size).toBe(128);
    expect(large.cellAt(large.durationMs / 2 + 40).size).toBe(64);
    expect(hide(seat, railFoot, 128).cellAt(430).size).toBe(128);
    expect(open(railFoot, seat, 32).cellAt(100).size).toBe(64);
  });
});
