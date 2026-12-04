import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MapPosition, OrganizationMapDocument } from '../model/organization-map-input';
import { OrganizationMap } from './OrganizationMap';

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
});
