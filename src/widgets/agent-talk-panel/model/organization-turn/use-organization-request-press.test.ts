import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const world = vi.hoisted(() => ({
  steps: [] as string[],
  refreshes: [] as boolean[],
}));

vi.mock('./use-organization-shape-refresh', () => ({
  useOrganizationShapeRefresh: () => async () => {
    world.steps.push('refresh');
    return world.refreshes.shift() ?? true;
  },
}));

import { useOrganizationRequestPress } from './use-organization-request-press';

/** A read that waits until `finish` is called, so a second press can land while the first prepares. */
function heldRead(request: string) {
  let finish: () => void = () => undefined;
  const done = new Promise<void>((resolve) => {
    finish = resolve;
  });
  return {
    finish,
    read: async () => {
      world.steps.push(`read ${request}`);
      await done;
      return request;
    },
  };
}

const sendStep = (request: string) => world.steps.push(`send ${request}`);
const sends = () => world.steps.filter((step) => step.startsWith('send'));

describe('useOrganizationRequestPress', () => {
  beforeEach(() => {
    world.steps = [];
    world.refreshes = [];
  });

  it('sends one request for two presses while the first prepares, and a second once the first is handed over', async () => {
    const hook = renderHook(() => useOrganizationRequestPress('/acme'));
    const first = heldRead('first');
    let firstPress: Promise<boolean> = Promise.resolve(false);
    let secondPress: Promise<boolean> = Promise.resolve(true);
    act(() => {
      firstPress = hook.result.current.prepare('/acme', first.read, sendStep);
      secondPress = hook.result.current.prepare('/acme', async () => 'second', sendStep);
    });
    expect(hook.result.current.preparing).toBe(true);
    await act(async () => {
      first.finish();
      await firstPress;
    });
    expect(await secondPress).toBe(false);
    expect(sends()).toEqual(['send first']);
    expect(hook.result.current.preparing).toBe(false);

    await act(async () => {
      await hook.result.current.prepare('/acme', async () => 'again', sendStep);
    });
    expect(sends()).toEqual(['send first', 'send again']);
  });

  it('makes the shape file current after the read and before the send', async () => {
    const hook = renderHook(() => useOrganizationRequestPress('/acme'));
    const held = heldRead('read-sources');
    held.finish();
    await act(async () => {
      expect(await hook.result.current.prepare('/acme', held.read, sendStep)).toBe(true);
    });
    expect(world.steps).toEqual(['read read-sources', 'refresh', 'send read-sources']);
  });

  it('sends nothing when the shape file could not be made current, and sends on the next press', async () => {
    world.refreshes = [false];
    const hook = renderHook(() => useOrganizationRequestPress('/acme'));
    await act(async () => {
      expect(await hook.result.current.prepare('/acme', async () => 'repair', sendStep)).toBe(false);
    });
    expect(sends()).toEqual([]);
    await act(async () => {
      expect(await hook.result.current.prepare('/acme', async () => 'repair', sendStep)).toBe(true);
    });
    expect(sends()).toEqual(['send repair']);
  });

  it('sends nothing for a folder switched away while the request was read', async () => {
    const hook = renderHook(({ rootPath }) => useOrganizationRequestPress(rootPath), { initialProps: { rootPath: '/acme' } });
    const held = heldRead('acme');
    let press: Promise<boolean> = Promise.resolve(true);
    act(() => {
      press = hook.result.current.prepare('/acme', held.read, sendStep);
    });
    hook.rerender({ rootPath: '/other' });
    await act(async () => {
      held.finish();
      expect(await press).toBe(false);
    });
    expect(world.steps).toEqual(['read acme']);
  });
});
