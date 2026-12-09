import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DoorScene, type DoorSceneSpec } from './DoorScene';
import { exampleScene, placeholderScene } from './door-scene';

const SPECS: DoorSceneSpec[] = [
  { key: 'example', compose: (width, height) => exampleScene({ project: 'shop', domains: ['a', 'b', 'c', 'd', 'e'] }, width, height) },
  { key: 'few', compose: (width, height) => placeholderScene(4, width, height) },
  { key: 'many', compose: (width, height) => placeholderScene(40, width, height) },
];

const layerKeys = (container: HTMLElement) => [...container.querySelectorAll('[data-scene-layer]')].map((layer) => layer.getAttribute('data-scene-layer'));

describe('DoorScene', () => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(536);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(512);
  });
  afterEach(() => vi.restoreAllMocks());

  it('keeps the receding picture to its own end when a third arrives at once, never drawing more than two', () => {
    const { container, rerender } = render(<DoorScene spec={SPECS[0]} />);
    rerender(<DoorScene spec={SPECS[1]} />);
    expect(layerKeys(container)).toEqual(['example', 'few']);

    rerender(<DoorScene spec={SPECS[2]} />);
    expect(layerKeys(container)).toEqual(['example', 'many']);

    const receding = container.querySelector('[data-scene-layer="example"]')!;
    // jsdom has no AnimationEvent, so React listens for the prefixed name; the name rides by hand.
    const ended = Object.assign(new Event('webkitAnimationEnd', { bubbles: true }), { animationName: 'motionDoorStageOut' });
    act(() => {
      receding.dispatchEvent(ended);
    });
    expect(layerKeys(container)).toEqual(['many']);
  });

  it('asked back for the picture that is receding, lets it go and draws it anew', () => {
    const { container, rerender } = render(<DoorScene spec={SPECS[0]} />);
    rerender(<DoorScene spec={SPECS[1]} />);
    rerender(<DoorScene spec={SPECS[0]} />);
    expect(layerKeys(container)).toEqual(['few', 'example']);
  });
});
