import { describe, expect, it } from 'vitest';
import { placeSwitcher, SWITCHER_BAR_GAP, SWITCHER_GAP } from './switcher-placement';

const rect = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom });
const chip = rect(96, 8, 196, 36);
const bar = rect(64, 0, 1512, 44);
const preferred = { width: 416, maxHeight: 640 };

describe('placeSwitcher', () => {
  it('drops from the chip, one gap under the title bar, with the scrim starting under the bar', () => {
    const placed = placeSwitcher({ trigger: chip, band: bar, viewport: { width: 1512, height: 949 }, ...preferred });
    expect(placed).toEqual({ left: 96, top: 44 + SWITCHER_GAP, width: 416, maxHeight: 640, scrimTop: 44 });
  });

  it('drops from a chip that stands alone, as on a map', () => {
    const mapChip = rect(412, 24, 520, 60);
    const placed = placeSwitcher({ trigger: mapChip, band: mapChip, viewport: { width: 1512, height: 949 }, ...preferred });
    expect(placed.top).toBe(60 + SWITCHER_GAP);
    expect(placed.scrimTop).toBe(60);
  });

  it('dims nothing of the title bar a map\'s shorter band stands in', () => {
    const placed = placeSwitcher({ trigger: chip, band: chip, titleBarHeight: 44, viewport: { width: 1512, height: 949 }, ...preferred });
    expect(placed.top).toBe(36 + SWITCHER_GAP);
    expect(placed.scrimTop).toBe(44);
  });

  it('drops from the left edge of the chrome bar a segment stands in, one bar gap under it', () => {
    const segment = rect(54, 28, 164, 56);
    const commandBar = rect(50, 24, 820, 60);
    const placed = placeSwitcher({ trigger: segment, band: commandBar, fromBandEdge: true, viewport: { width: 1512, height: 949 }, ...preferred });
    expect(placed.left).toBe(50);
    expect(placed.top).toBe(60 + SWITCHER_BAR_GAP);
    expect(placed.scrimTop).toBe(60);
  });

  it('keeps the same place at every width, so nothing rearranges between sizes', () => {
    const at = (width: number, height: number) =>
      placeSwitcher({ trigger: chip, band: rect(64, 0, width, 44), viewport: { width, height }, ...preferred });
    const places = [at(1040, 720), at(1280, 800), at(1512, 949), at(1920, 1080)].map((p) => [p.left, p.top]);
    expect(new Set(places.map(String)).size).toBe(1);
  });

  it('shrinks to the window rather than leaving it', () => {
    const placed = placeSwitcher({ trigger: chip, band: bar, viewport: { width: 400, height: 300 }, ...preferred });
    expect(placed.left + placed.width).toBe(400 - 16);
    expect(placed.top + placed.maxHeight).toBe(300 - 16);
  });
});
