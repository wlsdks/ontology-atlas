import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { nodeRadius } from '../model/node-shape';
import type { MapPosition, OrganizationMapDocument } from '../model/organization-map-input';
import { OrganizationMap, type OrganizationMapProps } from './OrganizationMap';

/** Frames run only when the test steps them, 16 ms apart. */
function manualFrames() {
  let queued = new Map<number, FrameRequestCallback>();
  let next = 1;
  let now = 0;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    queued.set(next, callback);
    return next++;
  });
  vi.stubGlobal('cancelAnimationFrame', (handle: number) => queued.delete(handle));
  return {
    step(count = 1) {
      for (let index = 0; index < count && queued.size > 0; index += 1) {
        const callbacks = [...queued.values()];
        queued = new Map();
        now += 16;
        act(() => callbacks.forEach((callback) => callback(now)));
      }
    },
  };
}

const doc = (slug: string, x: number): OrganizationMapDocument => ({ slug, type: 'role', title: slug, x, y: 0, home: null, notKnown: [], pastDue: false, degree: 1 });

type Hook = { pointOf(slug: string): { x: number; y: number } | null; isAsleep(): boolean };
const hook = () => (window as unknown as { __organizationMap: Hook }).__organizationMap;

describe('a drag on the organization map', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/?e2e=1');
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600, toJSON: () => ({}) });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    // Pointers 2 and 3 stand for a pen or a finger; jsdom knows only its mouse and refuses to capture them.
    vi.spyOn(Element.prototype, 'setPointerCapture').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    window.history.replaceState(null, '', '/');
  });

  it('ends when the pointer capture is lost: the node stays where it was dropped and the loop sleeps', () => {
    const frames = manualFrames();
    const moved: MapPosition[][] = [];
    render(
      <OrganizationMap
        documents={[doc('a', 0), doc('b', 100)]}
        links={[{ from: 'a', to: 'b', says: 'reports_to', bases: ['seen'], differs: false }]}
        selectedSlug={null}
        onSelect={() => {}}
        onMoved={(positions) => moved.push(positions)}
        relationLabel={(says) => says}
        typeLabel={(type) => type}
        label="map"
      />,
    );
    frames.step(400);
    expect(hook().isAsleep()).toBe(true);

    const canvas = screen.getByTestId('organization-map-canvas');
    const start = hook().pointOf('a')!;
    fireEvent.pointerDown(canvas, { pointerId: 1, button: 0, clientX: start.x, clientY: start.y });
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: start.x + 20, clientY: start.y });
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: start.x + 40, clientY: start.y });
    frames.step(3);
    // The up never arrives: the app was switched away mid-drag.
    fireEvent.lostPointerCapture(canvas, { pointerId: 1 });
    frames.step(400);

    expect(hook().isAsleep()).toBe(true);
    const dropped = hook().pointOf('a')!;
    expect(dropped.x).toBeCloseTo(start.x + 40, 1);
    expect(dropped.y).toBeCloseTo(start.y, 1);
    const reported = moved.at(-1)!.find((position) => position.slug === 'a')!;
    expect(reported.x).toBeGreaterThan(0);
  });

  /** The map at rest with documents `a` and `b`, `a` selected; each handler records what it heard. */
  function restingMap(overrides: Partial<OrganizationMapProps> = {}) {
    const frames = manualFrames();
    const heard = { picks: [] as Array<string | null>, starts: [] as string[], doubles: 0, moved: [] as MapPosition[][] };
    const props: OrganizationMapProps = {
      documents: [doc('a', 0), doc('b', 200)],
      links: [],
      selectedSlug: 'a',
      onSelect: () => {},
      onMoved: (positions) => heard.moved.push(positions),
      relationLabel: (says) => says,
      typeLabel: (type) => type,
      label: 'map',
      onPickStart: (from) => heard.starts.push(from),
      onPick: (target) => heard.picks.push(target),
      onGroundDoublePress: () => { heard.doubles += 1; },
      ...overrides,
    };
    const view = render(<OrganizationMap {...props} />);
    frames.step(400);
    return { frames, heard, props, view, canvas: screen.getByTestId('organization-map-canvas') };
  }

  /** How many screen pixels a node's drawn radius spans: the distance between two documents' points sets the scale. */
  const pixelsPerWorld = () => (hook().pointOf('b')!.x - hook().pointOf('a')!.x) / 200;

  it('keeps the fitted map clear of a note laid over its top, and leaves a view the person moved where it is', () => {
    const tall = [doc('a', 0), { ...doc('b', 200), y: 900 }];
    const { frames, props, view, canvas } = restingMap({ documents: tall, selectedSlug: null, topInsetPx: 0 });
    expect(hook().pointOf('a')!.y).toBeLessThan(160);
    view.rerender(<OrganizationMap {...props} topInsetPx={160} />);
    frames.step(400);
    const fitted = hook().pointOf('a')!;
    expect(fitted.y).toBeGreaterThan(160);
    fireEvent.pointerDown(canvas, { pointerId: 1, button: 0, clientX: 700, clientY: 300 });
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 680, clientY: 280 });
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 660, clientY: 260 });
    fireEvent.pointerUp(canvas, { pointerId: 1, clientX: 660, clientY: 260 });
    frames.step(400);
    const moved = hook().pointOf('a')!;
    expect(moved.y).not.toBeCloseTo(fitted.y, 0);
    view.rerender(<OrganizationMap {...props} topInsetPx={220} />);
    frames.step(400);
    expect(hook().pointOf('a')!.y).toBeCloseTo(moved.y, 1);
  });

  it('fits the map to a window made smaller while it is open, and leaves a view the person moved', () => {
    const resized: Array<() => void> = [];
    vi.stubGlobal('ResizeObserver', class { constructor(callback: () => void) { resized.push(callback); } observe() {} disconnect() {} });
    const stageOf = (width: number, height: number) => {
      vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: width, bottom: height, width, height, toJSON: () => ({}) });
      act(() => resized.forEach((callback) => callback()));
    };
    const wide = [doc('a', 0), { ...doc('b', 2000), y: 900 }];
    const { frames, canvas } = restingMap({ documents: wide, selectedSlug: null, bottomInsetPx: 40 });
    stageOf(500, 400);
    frames.step(400);
    for (const slug of ['a', 'b']) {
      const at = hook().pointOf(slug)!;
      expect([at.x > 0 && at.x < 500, at.y > 0 && at.y < 360], slug).toEqual([true, true]);
    }
    fireEvent.pointerDown(canvas, { pointerId: 1, button: 0, clientX: 450, clientY: 30 });
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 430, clientY: 60 });
    fireEvent.pointerUp(canvas, { pointerId: 1, clientX: 430, clientY: 60 });
    frames.step(400);
    const span = hook().pointOf('b')!.x - hook().pointOf('a')!.x;
    stageOf(700, 500);
    frames.step(400);
    expect(hook().pointOf('b')!.x - hook().pointOf('a')!.x).toBeCloseTo(span, 1);
  });

  it('draws a folder of two near documents no larger than their own size', () => {
    restingMap({ documents: [doc('a', 0), { ...doc('b', 200), x: 20 }], selectedSlug: null });
    expect(hook().pointOf('b')!.x - hook().pointOf('a')!.x).toBeLessThanOrEqual(20.001);
  });

  it('starts a relation from a drag that begins on the selected ring, and moves the node from one on its disc', () => {
    const { frames, heard, canvas } = restingMap();
    const centre = hook().pointOf('a')!;
    const ringX = centre.x + nodeRadius(1, { radius: 14, stepRatio: 1.26 }) * pixelsPerWorld() + 6;
    const placedReports = heard.moved.length;
    fireEvent.pointerDown(canvas, { pointerId: 1, button: 0, clientX: ringX, clientY: centre.y });
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: ringX + 40, clientY: centre.y + 30 });
    frames.step(3);
    expect(heard.starts).toEqual(['a']);
    expect(hook().pointOf('a')!.x).toBeCloseTo(centre.x, 3);
    fireEvent.pointerUp(canvas, { pointerId: 1, clientX: ringX + 40, clientY: centre.y + 30 });
    frames.step(400);
    // Let go on the ground: the state ends and the node never moved.
    expect(heard.picks).toEqual([null]);
    expect(heard.moved).toHaveLength(placedReports);
    expect(hook().isAsleep()).toBe(true);

    fireEvent.pointerDown(canvas, { pointerId: 2, button: 0, clientX: centre.x, clientY: centre.y });
    fireEvent.pointerMove(canvas, { pointerId: 2, clientX: centre.x + 20, clientY: centre.y });
    fireEvent.pointerMove(canvas, { pointerId: 2, clientX: centre.x + 40, clientY: centre.y });
    fireEvent.pointerUp(canvas, { pointerId: 2, clientX: centre.x + 40, clientY: centre.y });
    frames.step(400);
    expect(heard.starts).toEqual(['a']);
    expect(hook().pointOf('a')!.x).toBeCloseTo(centre.x + 40, 1);
  });

  it('picks the document a ring drag is let go on, and a cancelled one picks nothing and leaves the loop asleep', () => {
    const { frames, heard, canvas } = restingMap();
    const centre = hook().pointOf('a')!;
    const target = hook().pointOf('b')!;
    const ringX = centre.x + nodeRadius(1, { radius: 14, stepRatio: 1.26 }) * pixelsPerWorld() + 6;
    fireEvent.pointerDown(canvas, { pointerId: 1, button: 0, clientX: ringX, clientY: centre.y });
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: target.x, clientY: target.y });
    fireEvent.pointerUp(canvas, { pointerId: 1, clientX: target.x, clientY: target.y });
    expect(heard.picks).toEqual(['b']);

    fireEvent.pointerDown(canvas, { pointerId: 3, button: 0, clientX: ringX, clientY: centre.y });
    fireEvent.pointerMove(canvas, { pointerId: 3, clientX: target.x, clientY: target.y });
    fireEvent.lostPointerCapture(canvas, { pointerId: 3 });
    frames.step(400);
    expect(heard.picks).toEqual(['b', null]);
    expect(hook().isAsleep()).toBe(true);
  });

  it('leaves the pick-a-target state on Escape and on a press on the ground; a press on a document picks it', () => {
    const { heard, canvas, view, props } = restingMap();
    view.rerender(<OrganizationMap {...props} picking={{ from: 'a', joinable: new Set(['b']) }} />);
    fireEvent.keyDown(canvas, { key: 'Escape' });
    expect(heard.picks).toEqual([null]);
    const target = hook().pointOf('b')!;
    fireEvent.pointerDown(canvas, { pointerId: 1, button: 0, clientX: target.x, clientY: target.y });
    fireEvent.pointerDown(canvas, { pointerId: 2, button: 0, clientX: target.x, clientY: target.y + 150 });
    expect(heard.picks).toEqual([null, 'b', null]);
  });

  it('answers a double press on the ground and not one on a document', () => {
    const { heard, canvas } = restingMap({ selectedSlug: null });
    const onDocument = hook().pointOf('b')!;
    fireEvent.doubleClick(canvas, { clientX: onDocument.x, clientY: onDocument.y });
    expect(heard.doubles).toBe(0);
    fireEvent.doubleClick(canvas, { clientX: onDocument.x, clientY: onDocument.y + 150 });
    expect(heard.doubles).toBe(1);
  });
});
