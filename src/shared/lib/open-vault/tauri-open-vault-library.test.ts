import { afterEach, expect, it, vi } from 'vitest';

const runtime = vi.hoisted(() => ({ invoke: vi.fn(async () => ({})) }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: runtime.invoke, isTauri: () => true }));

import type { LibraryReader } from './library-protocol';
import { askOpenVaultLibrary } from './tauri-open-vault-library';

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** Each change of New York's clock in 2024 and 2025, and the minutes east of UTC from then on. */
const CHANGES = [['2024-03-10T07:00Z', -240], ['2024-11-03T06:00Z', -300], ['2025-03-09T07:00Z', -240], ['2025-11-02T06:00Z', -300]] as const;

it('tells Rust the first minute of every change of the reader’s clock', async () => {
  vi.useFakeTimers({ now: Date.parse('2025-12-18T00:00Z') });
  vi.spyOn(Date.prototype, 'getTimezoneOffset').mockImplementation(function offset(this: Date) {
    return -(CHANGES.findLast(([from]) => Date.parse(from) <= this.getTime())?.[1] ?? -300);
  });
  await askOpenVaultLibrary({ openId: 1, revision: 1 }, 'en', { asks: 'rows', base: null, measured: [] });
  const [, { reader }] = runtime.invoke.mock.calls[0] as unknown as [string, { reader: LibraryReader }];
  expect(reader.nowMs).toBe(Date.parse('2025-12-18T00:00Z'));
  expect(reader.zone[0]!.minutes).toBe(-300);
  expect(reader.zone.slice(1)).toEqual(CHANGES.map(([from, minutes]) => ({ fromMs: Date.parse(from), minutes })));
});
