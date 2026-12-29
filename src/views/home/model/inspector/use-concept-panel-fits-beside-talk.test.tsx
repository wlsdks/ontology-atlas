import { renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { useConceptPanelFitsBesideTalk } from './use-concept-panel-fits-beside-talk';

vi.mock('@/shared/lib/preferences/rail-names', () => ({ useRailWidth: () => 52 }));

const windowOf = (widthPx: number) => vi.stubGlobal('matchMedia', (query: string) => ({
  matches: widthPx <= Number(/max-width: ([\d.]+)px/.exec(query)![1]),
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
}));

afterEach(() => vi.unstubAllGlobals());

it.each([
  { widthPx: 1440, talkWidthPx: 420, fits: true },
  { widthPx: 1208, talkWidthPx: 420, fits: true },
  { widthPx: 1207, talkWidthPx: 420, fits: false },
  { widthPx: 1440, talkWidthPx: 700, fits: false },
  { widthPx: 1040, talkWidthPx: 420, fits: false },
])('in a window of $widthPx beside a talk of $talkWidthPx: $fits', ({ widthPx, talkWidthPx, fits }) => {
  windowOf(widthPx);
  expect(renderHook(() => useConceptPanelFitsBesideTalk(talkWidthPx)).result.current).toBe(fits);
});
