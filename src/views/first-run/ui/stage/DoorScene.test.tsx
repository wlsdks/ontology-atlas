import { act, render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DoorScene, type DoorSceneSpec } from './DoorScene';
import { readVaultMapSummary } from '@/shared/lib/vault-folder/map-summary';
import { mapSummaryOf, type WrittenNote } from '@/tests/helpers/ontology-through-rust';

import { doorExample, exampleScene } from './door-examples';
import { codeScene, placeholderScene, summaryScene } from './door-scene';

const SPECS: DoorSceneSpec[] = [
  { key: 'example', compose: (width, height) => exampleScene(doorExample('match-server'), { project: 'server', domains: ['a', 'b', 'c', 'd'] }, width, height) },
  { key: 'few', compose: (width, height) => placeholderScene(4, width, height) },
  { key: 'many', compose: (width, height) => placeholderScene(40, width, height) },
];

const islands = readVaultMapSummary(await mapSummaryOf([
  { slug: 'p', frontmatter: { kind: 'project', domains: ['a'] } },
  { slug: 'a', title: 'A', frontmatter: { kind: 'domain', capabilities: ['c'] } },
  { slug: 'c', frontmatter: { kind: 'capability' } },
]))!;
const ISLANDS: DoorSceneSpec = { key: 'islands', compose: (width, height) => summaryScene(islands, width, height) };

const layerKeys = (container: HTMLElement) => [...container.querySelectorAll('[data-scene-layer]')].map((layer) => layer.getAttribute('data-scene-layer'));
const leavingOf = (container: HTMLElement, key: string) => container.querySelector(`[data-scene-layer="${key}"]`)!.getAttribute('data-leaving');

/** jsdom has no AnimationEvent, so React listens for the prefixed name; the name rides by hand. */
function endAnimation(element: Element, animationName: string) {
  act(() => {
    element.dispatchEvent(Object.assign(new Event('webkitAnimationEnd', { bubbles: true }), { animationName }));
  });
}

/** The animation frames asked for and not yet run; `paint` runs the ones due, a frame at a time. */
let frames: FrameRequestCallback[] = [];
function paint(count = 2) {
  for (let frame = 0; frame < count; frame += 1) {
    const due = frames;
    frames = [];
    act(() => {
      for (const callback of due) callback(performance.now());
    });
  }
}
/** A new spec, and the two frames after which the scene adopts it. */
function swap(rerender: (ui: ReactElement) => void, spec: DoorSceneSpec) {
  rerender(<DoorScene spec={spec} />);
  paint();
}

describe('DoorScene', () => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(536);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(512);
    frames = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => frames.push(callback));
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((handle) => {
      frames = frames.filter((_, index) => index + 1 !== handle);
    });
  });
  afterEach(() => vi.restoreAllMocks());

  it('composes a new picture in neither the frame that asked for it nor the next, then in one render', () => {
    const compose = vi.fn((width: number, height: number) => placeholderScene(4, width, height));
    const { container, rerender } = render(<DoorScene spec={SPECS[0]} />);
    rerender(<DoorScene spec={{ key: 'next', compose }} />);
    expect(compose).not.toHaveBeenCalled();
    expect(layerKeys(container)).toEqual(['example']);
    paint(1);
    expect(compose).not.toHaveBeenCalled();
    paint(1);
    expect(layerKeys(container)).toEqual(['example', 'next']);
    expect(compose).toHaveBeenCalledTimes(1);
  });

  it('keeps counting its two frames through a re-render that asks for the same picture again', () => {
    const { container, rerender } = render(<DoorScene spec={SPECS[0]} />);
    rerender(<DoorScene spec={SPECS[1]} />);
    paint(1);
    rerender(<DoorScene spec={{ ...SPECS[1] }} />);
    paint(1);
    expect(layerKeys(container)).toEqual(['example', 'few']);
  });

  it('crossfades a picture cut off before it grew, keeps the receding one to its own end, and drops each as its exit ends', () => {
    const { container, rerender } = render(<DoorScene spec={SPECS[0]} />);
    swap(rerender, SPECS[1]);
    expect(layerKeys(container)).toEqual(['example', 'few']);
    expect(leavingOf(container, 'example')).toBe('recede');

    swap(rerender, SPECS[2]);
    expect(layerKeys(container)).toEqual(['example', 'few', 'many']);
    expect(leavingOf(container, 'few')).toBe('fade');

    endAnimation(container.querySelector('[data-scene-layer="example"]')!, 'motionDoorStageOut');
    expect(layerKeys(container)).toEqual(['few', 'many']);
    endAnimation(container.querySelector('[data-scene-layer="few"]')!, 'motionDoorStageFadeOut');
    expect(layerKeys(container)).toEqual(['many']);
  });

  it('never keeps more than two pictures leaving, however fast the rows change', () => {
    const { container, rerender } = render(<DoorScene spec={SPECS[0]} />);
    for (const spec of [SPECS[1], SPECS[2], SPECS[0], SPECS[1]]) swap(rerender, spec);
    expect(container.querySelectorAll('[data-leaving]').length).toBeLessThanOrEqual(2);
  });

  it('blooms each band of a large map out of its own domain, not from where its island travelled', async () => {
    const docs: WrittenNote[] = [{ slug: 'p', frontmatter: { kind: 'project' } }, { slug: 'd', title: 'D', frontmatter: { kind: 'domain' } }];
    for (let m = 0; m < 120; m += 1) docs.push({ slug: `c${m}`, frontmatter: { kind: 'capability', domain: 'd' } });
    const large = readVaultMapSummary(await mapSummaryOf(docs))!;
    const { container } = render(<DoorScene spec={{ key: 'large', compose: (width, height) => summaryScene(large, width, height) }} />);
    const bands = [...container.querySelectorAll<SVGGElement>('.door-island-member-in')];
    expect(bands.length).toBeGreaterThan(0);
    for (const band of bands) {
      expect(band.style.getPropertyValue('--from-x')).toBe('0px');
      expect(band.style.getPropertyValue('--from-y')).toBe('0px');
    }
  });

  it('draws a grown map of islands back into its hub when the next one comes', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const { container, rerender } = render(<DoorScene spec={SPECS[0]} />);
      swap(rerender, ISLANDS);
      expect(container.querySelector('[data-scene-layer="islands"] .door-island-in')).not.toBeNull();
      act(() => {
        vi.advanceTimersByTime(200);
      });
      swap(rerender, SPECS[1]);
      expect(leavingOf(container, 'islands')).toBe('contract');
    } finally {
      vi.useRealTimers();
    }
  });

  it('swaps to and from a cut picture in one render, with nothing left receding under it', () => {
    const cut: DoorSceneSpec = { ...SPECS[1], key: 'step', cut: true };
    const { container, rerender } = render(<DoorScene spec={SPECS[0]} />);
    swap(rerender, SPECS[2]);
    swap(rerender, cut);
    expect(layerKeys(container)).toEqual(['step']);
    swap(rerender, SPECS[0]);
    expect(layerKeys(container)).toEqual(['example']);
    expect(container.querySelector('[data-leaving]')).toBeNull();
  });

  it('walks an example\'s ordered light with no ring and no swell, and sets its hub\'s name on no plate', () => {
    const names = { project: 'Sales data', domains: ['Ingest', 'Clean', 'Load', 'Reports'] };
    const { container } = render(<DoorScene spec={{ key: 'sales', compose: (width, height) => exampleScene(doorExample('sales-pipeline'), names, width, height) }} />);
    expect(container.querySelectorAll('[data-scene-walk]').length).toBe(1);
    expect(container.querySelectorAll('[data-walk-spark]').length).toBe(4);
    expect(container.querySelector('.motion-door-stage-ring, .motion-door-stage-halo, .motion-door-stage-pulse')).toBeNull();
    expect(container.querySelector('[data-walk-halo]')).not.toBeNull();
    const hubName = container.querySelector<HTMLElement>('[data-scene-label="p"]')!;
    expect(hubName.dataset.plated).toBeUndefined();
    expect(hubName.className).not.toMatch(/\bbg-/);
  });

  it('draws no light at all on an example whose data defines no order', () => {
    const { container } = render(<DoorScene spec={SPECS[0]} />);
    expect(container.querySelector('[data-scene-walk], .motion-door-stage-light, [data-walk-halo]')).toBeNull();
    expect(container.querySelector<HTMLElement>('[data-scene-label="p"]')!.className).not.toMatch(/\bbg-/);
  });

  it('draws no light, ring or halo on a starter\'s preview, and no plate on its hub\'s name where no line runs under it', () => {
    const { container } = render(<DoorScene spec={{ key: 'code', compose: (width, height) => codeScene(width, height) }} />);
    expect(container.querySelector('[data-scene-walk], .motion-door-stage-light, [data-walk-halo]')).toBeNull();
    for (const name of container.querySelectorAll<HTMLElement>('[data-scene-label]')) {
      expect(/\bbg-/.test(name.className), name.textContent ?? '').toBe(name.dataset.plated === 'true');
    }
  });

  it('asked back for the picture that is receding, lets it go and draws it anew', () => {
    const { container, rerender } = render(<DoorScene spec={SPECS[0]} />);
    swap(rerender, SPECS[1]);
    swap(rerender, SPECS[0]);
    expect(layerKeys(container)).toEqual(['few', 'example']);
  });
});
