// @vitest-environment jsdom
import { emit } from '@tauri-apps/api/event';
import { clearMocks, mockIPC, mockWindows } from '@tauri-apps/api/mocks';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { restWhileCovered } from './covered-window';

let system: DocumentVisibilityState = 'visible';
const heard = vi.fn();

describe('a page behind other windows', () => {
  beforeEach(() => {
    system = 'visible';
    vi.spyOn(Document.prototype, 'visibilityState', 'get').mockImplementation(() => system);
    mockWindows('main');
    mockIPC(() => undefined, { shouldMockEvents: true });
    vi.stubGlobal('isTauri', true);
    document.addEventListener('visibilitychange', heard);
  });
  afterEach(() => {
    document.removeEventListener('visibilitychange', heard);
    heard.mockClear();
    Reflect.deleteProperty(document, 'visibilityState');
    Reflect.deleteProperty(document, 'hidden');
    clearMocks();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('is hidden while covered and visible once any of it shows, told once each', async () => {
    restWhileCovered();
    await emit('window-covered', true);
    await emit('window-covered', true);
    expect([document.visibilityState, document.hidden]).toEqual(['hidden', true]);
    expect(heard).toHaveBeenCalledTimes(1);
    await emit('window-covered', false);
    expect([document.visibilityState, document.hidden]).toEqual(['visible', false]);
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it("leaves the system's own answer standing", async () => {
    restWhileCovered();
    system = 'hidden';
    expect([document.visibilityState, document.hidden]).toEqual(['hidden', true]);
    await emit('window-covered', true);
    await emit('window-covered', false);
    expect(document.visibilityState).toBe('hidden');
    expect(heard).not.toHaveBeenCalled();
  });

  it('changes nothing in a browser', () => {
    vi.stubGlobal('isTauri', false);
    restWhileCovered();
    expect(Object.getOwnPropertyDescriptor(document, 'visibilityState')).toBeUndefined();
  });
});
