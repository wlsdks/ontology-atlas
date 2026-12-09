import { afterEach, describe, expect, it, vi } from 'vitest';

import { sendAttentionTest } from './use-attention-readiness';

const tauri = vi.hoisted(() => ({ invoke: vi.fn(), isTauri: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => tauri);

const COPY = { title: 'Atlas can reach you', body: 'This is how.' };
const BOTH = { systemNotification: true, dock: true };

function answer(readiness: unknown, overrides: Record<string, () => unknown> = {}) {
  tauri.isTauri.mockReturnValue(true);
  tauri.invoke.mockImplementation((command: string) => {
    const override = overrides[command];
    if (override) return Promise.resolve().then(override);
    if (command === 'attention_readiness') return Promise.resolve(readiness);
    return Promise.resolve(null);
  });
}

const commands = () => tauri.invoke.mock.calls.map(([command]) => command);

afterEach(() => {
  tauri.invoke.mockReset();
  tauri.isTauri.mockReset();
});

describe('sendAttentionTest', () => {
  it('asks nothing in a browser and says only the app can do it', async () => {
    tauri.isTauri.mockReturnValue(false);
    expect(await sendAttentionTest(BOTH, COPY)).toBe('unavailable');
    expect(tauri.invoke).not.toHaveBeenCalled();
  });

  it('sends the notification and asks the Dock once, asking the system for no permission', async () => {
    answer({ platform: 'macos', notifications: 'available' });
    expect(await sendAttentionTest(BOTH, COPY)).toBe('sent');
    expect(commands()).toEqual(['attention_readiness', 'attention_notify', 'attention_request']);
    expect(tauri.invoke).toHaveBeenCalledWith('attention_notify', COPY);
    expect(tauri.invoke).toHaveBeenCalledWith('attention_request', { waiting: false });
  });

  it('still asks the Dock when the notification part did not load, and says so when nothing else is on', async () => {
    answer({ platform: 'macos', notifications: 'unavailable' });
    expect(await sendAttentionTest(BOTH, COPY)).toBe('sent');
    expect(commands()).toEqual(['attention_readiness', 'attention_request']);
    tauri.invoke.mockClear();
    expect(await sendAttentionTest({ systemNotification: true, dock: false }, COPY)).toBe('blocked');
    expect(commands()).toEqual(['attention_readiness']);
  });

  it('reports a refusal instead of throwing when the call fails', async () => {
    answer({ platform: 'windows', notifications: 'available' }, { attention_notify: () => { throw new Error('plugin missing'); } });
    expect(await sendAttentionTest(BOTH, COPY)).toBe('blocked');
  });

  it('sends nothing when both deliveries are off', async () => {
    answer({ platform: 'macos', notifications: 'available' });
    expect(await sendAttentionTest({ systemNotification: false, dock: false }, COPY)).toBe('nothing');
    expect(tauri.invoke).not.toHaveBeenCalled();
  });
});
