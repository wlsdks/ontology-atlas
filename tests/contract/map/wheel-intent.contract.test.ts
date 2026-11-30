import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { createPointerZoomHandlers } from '@/widgets/ontology-map/ui/input/topology-pointer-zoom';
import type { PointerContext } from '@/widgets/ontology-map/ui/input/topology-pointer-context';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8');

/** Runs one wheel event through the map's wheel handler and reports whether it took the page's scroll. */
function swallowsWheel(wheelIntent: PointerContext['wheelIntent'], ctrlKey: boolean): boolean {
  const ctx = {
    wheelIntent,
    viewportRef: { current: { width: 800, height: 600 } },
  } as unknown as PointerContext;
  const preventDefault = vi.fn();
  createPointerZoomHandlers(ctx).handleWheel({ ctrlKey, deltaY: 40, deltaMode: 0, preventDefault } as unknown as WheelEvent);
  return preventDefault.mock.calls.length > 0;
}

/** A map inside a scrolling document must not swallow the page wheel. */
describe('wheel intent: a map inside a scrolling document', () => {
  it('under page-scroll intent a plain wheel is left to the page', () => {
    expect(swallowsWheel('page-scroll', false)).toBe(false);
  });

  it('under page-scroll intent an explicit pinch still zooms the map', () => {
    expect(swallowsWheel('page-scroll', true)).toBe(true);
  });

  it('the workbench, with no intent given, keeps the wheel for zoom', () => {
    expect(swallowsWheel(undefined, false)).toBe(true);
  });

  it('a vertical swipe follows the same contract, with touch-action tracking the intent', () => {
    const widget = read('src/widgets/ontology-map/ui/OntologyMap.tsx');
    // `none` swallows vertical swipes too, so the page does not move at all on a phone.
    expect(widget).toMatch(/wheelIntent === "page-scroll" \? "pan-y" : "none"/);
  });
});
