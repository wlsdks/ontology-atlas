import { expect, it, vi } from 'vitest';

import { invokeOf } from '@/tests/helpers/fake-operations';

import { pressAtOnce } from './press';

const native = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke }));

const input = { repositoryPath: '/shop', step: 'incremental' } as const;
const press = () => pressAtOnce('build_output_clear', input);

it('presses the offer it was given and answers how each target ended', async () => {
  const ends = [
    { kind: 'done', did: { freeBytes: 5, isCutShort: false } },
    { kind: 'not-done', failure: { code: 'build-output-stays', class: 'not-now', retry: { kind: 'never' } } },
  ] as const;
  const asked: unknown[] = [];
  native.invoke.mockImplementation(invokeOf({
    build_output_clear: (ask) => {
      asked.push(ask);
      return ask.ask === 'offer' ? { act: 'build_output_clear', id: 'offer-7', shown: null } : [...ends];
    },
  }));
  expect(await press()).toEqual({ kind: 'ok', value: ends });
  expect(asked).toEqual([{ ask: 'offer', input }, { ask: 'press', id: 'offer-7' }]);
});

it('presses nothing where the offer is refused', async () => {
  const refused = { code: 'build-output-nothing-to-clear', class: 'not-now', retry: { kind: 'ask' } } as const;
  native.invoke.mockReset().mockImplementation(invokeOf({ build_output_clear: () => ({ refused }) }));
  expect(await press()).toEqual({ kind: 'failed', failure: refused });
  expect(native.invoke).toHaveBeenCalledTimes(1);
});
