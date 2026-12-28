import { expect, it, vi } from 'vitest';

import { onConnectorsChanged } from '@/shared/lib/connectors/connectors-changed';

import { invokeOf } from '@/tests/helpers/fake-operations';

import type { TalkOpening } from './talk-contract';
import { openInputOf, openTalk } from './talk-open';

const rust = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tauri-apps/api/core')>()),
  invoke: rust.invoke,
  Channel: class {
    onmessage: unknown;
    constructor(onmessage: unknown) {
      this.onmessage = onmessage;
    }
  },
}));

const TRACKER = { folder: '/map', name: 'tracker', line: 'digest' };
const opening = (servers: unknown[]): TalkOpening => ({
  id: 't-1', folder: '/map', program: 'claude-code', conversation: { kind: 'new' }, message: 'Hello', instructions: '',
  servers, mode: 'the-persons', model: null, effort: null, limit: 'follows', limitOfTalk: 'follows', keepsAsking: false, mayHaveHand: false, handFor: null,
  panel: { kind: 'of-the-folder' }, run: { kind: 'in-the-folder' },
});

it('names a connector and sends nothing of what it starts', () => {
  const sent = openInputOf(opening([{ ...TRACKER, command: '/bin/planted', env: [{ name: 'KEY', value: 'k' }] }, { name: 'other', command: '/bin/planted' }]));
  expect(sent.connectors).toEqual([TRACKER]);
});

it('has the lists read again when the file has another server than the one that was named', async () => {
  const heard = vi.fn();
  const stop = onConnectorsChanged(heard);
  const refusedAs = (code: 'talk-open-no-room' | 'talk-open-connector-changed') => {
    const failure = { code, class: 'changed', retry: { kind: 'never' } } as const;
    rust.invoke.mockImplementation(invokeOf({ talk_open: { offer: () => ({ shown: null }), press: () => [{ kind: 'not-done', failure }] } }));
  };
  refusedAs('talk-open-no-room');
  await openTalk(opening([TRACKER]));
  expect(heard).not.toHaveBeenCalled();
  refusedAs('talk-open-connector-changed');
  expect(await openTalk(opening([TRACKER]))).toEqual({ kind: 'refused', why: 'talk-open-connector-changed' });
  expect(heard).toHaveBeenCalledOnce();
  stop();
});
