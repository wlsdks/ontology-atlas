/** A map area in CSS pixels. */
export interface SampleLayoutSize {
  width: number;
  height: number;
}

/**
 * One window size the `/sample` positions are written for: the map's canvas in that window and
 * the area its layout request carries (`frame.areaPx`, the overview's entry area in the canvas).
 */
export interface SampleLayoutFrame {
  /** The window, `<width>x<height>`; the key of the frame's answer in a positions file. */
  name: string;
  canvasPx: SampleLayoutSize;
  areaPx: SampleLayoutSize;
}

/** The locales `/sample` is served in, each with its own positions file. */
export type SampleLayoutLocale = 'en' | 'ko' | 'ja' | 'zh';

/** Where the measured windows put the map in a page whose heading takes the English height. */
const LATIN_HEADING: readonly SampleLayoutFrame[] = [
  { name: '1512x982', canvasPx: { width: 1512, height: 665.984375 }, areaPx: { width: 1354.7, height: 512.9848000000001 } },
  { name: '1280x800', canvasPx: { width: 1280, height: 483.984375 }, areaPx: { width: 1134.3, height: 340.0848 } },
  { name: '1920x1080', canvasPx: { width: 1920, height: 763.984375 }, areaPx: { width: 1742.3, height: 606.0848 } },
  { name: '834x1194', canvasPx: { width: 834, height: 841 }, areaPx: { width: 710.6, height: 679.25 } },
  { name: '390x844', canvasPx: { width: 390, height: 491 }, areaPx: { width: 288.8, height: 346.75 } },
  { name: '1440x900', canvasPx: { width: 1440, height: 583.984375 }, areaPx: { width: 1286.3, height: 435.08480000000003 } },
  { name: '1366x768', canvasPx: { width: 1366, height: 451.984375 }, areaPx: { width: 1216, height: 309.68479999999994 } },
  { name: '1536x864', canvasPx: { width: 1536, height: 547.984375 }, areaPx: { width: 1377.5, height: 400.88480000000004 } },
  { name: '1280x720', canvasPx: { width: 1280, height: 447 }, areaPx: { width: 1134.3, height: 304.95 } },
  { name: '1024x768', canvasPx: { width: 1024, height: 451.984375 }, areaPx: { width: 891.0999999999999, height: 309.68479999999994 } },
  { name: '1470x956', canvasPx: { width: 1470, height: 639.984375 }, areaPx: { width: 1314.8, height: 488.2848 } },
  { name: '768x1024', canvasPx: { width: 768, height: 671 }, areaPx: { width: 647.9, height: 517.75 } },
];

/** The same windows where the heading takes the Korean and Chinese height, which leaves the map more room. */
const TALLER_ROOM: readonly SampleLayoutFrame[] = [
  { name: '1512x982', canvasPx: { width: 1512, height: 690.625 }, areaPx: { width: 1354.7, height: 536.39375 } },
  { name: '1280x800', canvasPx: { width: 1280, height: 508.625 }, areaPx: { width: 1134.3, height: 363.49375 } },
  { name: '1920x1080', canvasPx: { width: 1920, height: 788.625 }, areaPx: { width: 1742.3, height: 629.49375 } },
  { name: '834x1194', canvasPx: { width: 834, height: 841 }, areaPx: { width: 710.6, height: 679.25 } },
  { name: '390x844', canvasPx: { width: 390, height: 491 }, areaPx: { width: 288.8, height: 346.75 } },
  { name: '1440x900', canvasPx: { width: 1440, height: 608.625 }, areaPx: { width: 1286.3, height: 458.49375 } },
  { name: '1366x768', canvasPx: { width: 1366, height: 476.625 }, areaPx: { width: 1216, height: 333.09375 } },
  { name: '1536x864', canvasPx: { width: 1536, height: 572.625 }, areaPx: { width: 1377.5, height: 424.29375 } },
  { name: '1280x720', canvasPx: { width: 1280, height: 447 }, areaPx: { width: 1134.3, height: 304.95 } },
  { name: '1024x768', canvasPx: { width: 1024, height: 476.625 }, areaPx: { width: 891.0999999999999, height: 333.09375 } },
  { name: '1470x956', canvasPx: { width: 1470, height: 664.625 }, areaPx: { width: 1314.8, height: 511.69374999999997 } },
  { name: '768x1024', canvasPx: { width: 768, height: 671 }, areaPx: { width: 647.9, height: 517.75 } },
];

/**
 * The map areas the `/sample` positions are laid out for, per locale, measured on the built site
 * in Chromium at 1512x982, 1280x800, 1920x1080, 834x1194, 390x844, the common laptop windows
 * (1440x900, 1366x768, 1536x864, 1280x720, 1024x768, 1470x956) and 768x1024: the area each
 * window's map asked its layout for. A visitor's window gets the frame nearest in width and height
 * (`sample-flat-layout-source.ts`), and the camera fits it. Changing a frame makes every
 * positions file stale until `node scripts/web/sample-layout/write-sample-layout.mjs` runs.
 */
export const SAMPLE_LAYOUT_FRAMES: Readonly<Record<SampleLayoutLocale, readonly SampleLayoutFrame[]>> = {
  en: LATIN_HEADING,
  ko: TALLER_ROOM,
  ja: LATIN_HEADING,
  zh: TALLER_ROOM,
};
