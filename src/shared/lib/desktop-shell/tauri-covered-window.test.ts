// @vitest-environment jsdom
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { restWhileCovered } from './tauri-covered-window';

let system: DocumentVisibilityState;
let hasFocus: boolean;
let covered: boolean | null;
let asked: number;
let refuses: boolean;
const heard = vi.fn(() => document.visibilityState);
const states = () => heard.mock.results.map(({ value }) => value);
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const turn = (focus: boolean) => {
  hasFocus = focus;
  window.dispatchEvent(new Event(focus ? 'focus' : 'blur'));
};

describe('a page behind other windows', () => {
  const added: Array<[EventTarget, string, EventListenerOrEventListenerObject]> = [];

  beforeEach(() => {
    vi.useFakeTimers();
    Object.assign(globalThis, { isTauri: true });
    system = 'visible';
    hasFocus = false;
    covered = true;
    asked = 0;
    refuses = false;
    vi.spyOn(Document.prototype, 'visibilityState', 'get').mockImplementation(() => system);
    vi.spyOn(document, 'hasFocus').mockImplementation(() => hasFocus);
    for (const target of [window, document]) {
      const add = target.addEventListener.bind(target);
      vi.spyOn(target, 'addEventListener').mockImplementation((type: string, listener: EventListenerOrEventListenerObject) => {
        added.push([target, type, listener]);
        add(type, listener);
      });
    }
    // As Rust does: it answers what is new, looks again each quarter second, and gives up holding after thirty.
    mockIPC(async (_command, args) => {
      const { known } = args as { known: boolean | null };
      asked += 1;
      for (let waited = 0; ; waited += 250) {
        if (refuses) throw new Error('refused');
        if (covered !== known || waited >= 30_000) return covered;
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    });
  });
  afterEach(() => {
    for (const [target, type, listener] of added.splice(0)) target.removeEventListener(type, listener);
    heard.mockClear();
    Reflect.deleteProperty(document, 'visibilityState');
    Reflect.deleteProperty(document, 'hidden');
    Reflect.deleteProperty(globalThis, 'isTauri');
    clearMocks();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  const start = () => {
    restWhileCovered();
    document.addEventListener('visibilitychange', heard);
  };

  it('rests after ten covered seconds and wakes within a quarter second of showing', async () => {
    start();
    await pass(9_900);
    expect(document.hidden).toBe(false);
    await pass(200);
    expect([document.visibilityState, document.hidden]).toEqual(['hidden', true]);
    covered = false;
    await pass(260);
    expect([document.visibilityState, document.hidden]).toEqual(['visible', false]);
    expect(states()).toEqual(['hidden', 'visible']);
    expect(asked).toBe(3);
    // Shown for one look, so the ten seconds begin again.
    covered = true;
    await pass(9_900);
    expect(document.hidden).toBe(false);
  });

  it('wakes at once with focus, looks at nothing while it has it, and drops an answer from before', async () => {
    start();
    await pass(10_100);
    expect(document.hidden).toBe(true);
    turn(true);
    expect(document.hidden).toBe(false);
    const before = asked;
    await pass(60_000);
    expect(document.hidden).toBe(false);
    expect(asked).toBe(before);
    expect(states()).toEqual(['hidden', 'visible']);
    turn(false);
    await pass(9_900);
    expect(document.hidden).toBe(false);
    await pass(200);
    expect(document.hidden).toBe(true);
  });

  it("leaves a page the system hides alone, and begins anew when it shows", async () => {
    start();
    await pass(10_100);
    system = 'hidden';
    document.dispatchEvent(new Event('visibilitychange'));
    const before = asked;
    await pass(60_000);
    expect(asked).toBe(before);
    expect(document.visibilityState).toBe('hidden');
    system = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    expect(document.visibilityState).toBe('visible');
    await pass(10_100);
    expect(document.hidden).toBe(true);
  });

  it('wakes when a look fails, and says so', async () => {
    const said: unknown[] = [];
    const hear = (failure: unknown) => void said.push(failure);
    process.on('unhandledRejection', hear);
    start();
    await pass(10_100);
    expect(document.hidden).toBe(true);
    refuses = true;
    await pass(260);
    expect(document.hidden).toBe(false);
    vi.useRealTimers();
    await new Promise((resolve) => setTimeout(resolve, 0));
    process.off('unhandledRejection', hear);
    expect(said).toHaveLength(1);
  });

  it('asks once where Atlas does not look, and never in a browser', async () => {
    covered = null;
    start();
    await pass(60_000);
    expect([asked, document.hidden]).toEqual([1, false]);
    Reflect.deleteProperty(globalThis, 'isTauri');
    Reflect.deleteProperty(document, 'visibilityState');
    restWhileCovered();
    expect(Object.getOwnPropertyDescriptor(document, 'visibilityState')).toBeUndefined();
  });
});
