import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  BRAND_MARK_ASSET,
  BRAND_MARK_NATIVE_SIZE,
  BrandMark,
  type BrandMarkDetail,
} from '@/shared/ui/marks/brand-mark';
import {
  MASCOT_MASTERS,
  MASCOT_MOTION_ROWS,
  mascotDetailForLogicalSize,
  readMascotMasters,
  readMascotMotionRows,
  readMascotTrayTemplates,
} from '../../../scripts/brand/build-brand-assets.mjs';
import { ICON_RASTER_PLAN } from '../../../scripts/brand/build-brand-raster.mjs';

const DETAILS: BrandMarkDetail[] = ['full', 'compact', 'micro'];

describe('pixel mascot brand parity', () => {
  it('the runtime component and source contract share the same three-tier ladder', () => {
    expect(Object.keys(MASCOT_MASTERS)).toEqual(DETAILS);
    for (const detail of DETAILS) {
      const image = renderToStaticMarkup(createElement(BrandMark, { detail }));
      expect(image).toContain(`data-brand-native-size="${MASCOT_MASTERS[detail].width}"`);
      expect(BRAND_MARK_NATIVE_SIZE[detail]).toBe(MASCOT_MASTERS[detail].width);
      expect(BRAND_MARK_ASSET[detail]).toContain(`mascot-${detail}`);
    }
  });

  it('every declared master, motion row and menu-bar template reads as the RGBA grid it declares', () => {
    // Each reader throws on a missing file, another size or a PNG without an alpha channel.
    expect(Object.values(readMascotMasters()).every(({ base64 }) => base64.length > 100)).toBe(true);
    expect(Object.keys(readMascotMotionRows()).sort()).toEqual(Object.keys(MASCOT_MOTION_ROWS).sort());
    const { oneX, twoX } = readMascotTrayTemplates();
    expect([twoX.width, twoX.height]).toEqual([oneX.width * 2, oneX.height * 2]);
  });

  it('logical sizes select the authored miniatures before Retina scaling', () => {
    expect(mascotDetailForLogicalSize(16)).toBe('micro');
    expect(mascotDetailForLogicalSize(18)).toBe('micro');
    expect(mascotDetailForLogicalSize(20)).toBe('compact');
    expect(mascotDetailForLogicalSize(48)).toBe('compact');
    expect(mascotDetailForLogicalSize(64)).toBe('full');
  });

  it('OS icon plans keep the same art at one logical size across density', () => {
    const plan = new Map(ICON_RASTER_PLAN.map(([name, detail]) => [name, detail]));
    expect(plan.size).toBeGreaterThan(0);
    expect(new Set(plan.values()).size).toBe(1);
  });
});
