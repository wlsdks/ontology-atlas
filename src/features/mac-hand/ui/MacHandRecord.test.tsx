import { cleanup, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { invokeOf } from '@/tests/helpers/fake-operations';

import failures from '../../../../messages/en/failures.json';
import macHandRecord from '../../../../messages/en/macHandRecord.json';
import macHandTalk from '../../../../messages/en/macHandTalk.json';
import type { HandAtWork, HandRecord, HandStep } from '../contract';
import { MacHandRecord } from './MacHandRecord';

const runtime = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true, invoke: runtime.invoke }));
beforeEach(() => void runtime.invoke.mockImplementation(invokeOf({ hand_app_icon: () => ({ png: null }) })));
afterEach(cleanup);

/** Once the letter that stands for the icon is there, nothing is still on its way. */
async function shows(step: Pick<HandStep, 'act' | 'part' | 'became'>, more: Partial<HandRecord> = {}, waits: HandAtWork['waits'] | null = null) {
  const record: HandRecord = {
    id: 'r1', conversation: 'c1', app: { id: 'com.apple.mail', name: 'Mail' }, startedAt: '2026-12-27T00:00:00.000Z', tookMs: 1, readAt: null, seen: null,
    steps: [{ n: 1, text: null, what: null, ...step }], ending: { kind: 'stopped', sent: step.part }, ...more,
  };
  const waiting: HandAtWork | null = waits && { conversation: 'c1', app: record.app, beganAt: record.startedAt, lastActAt: record.startedAt, waits, isStopped: false, isTurnOpen: false, steps: record.steps };
  render(
    <IntlProvider locale="en" timeZone="UTC" messages={{ macHandRecord, macHandTalk, failures }}>
      <MacHandRecord record={record} waiting={waiting} isListAddedTo onGoOn={() => undefined} />
    </IntlProvider>,
  );
  await screen.findByText('M');
  return screen.getByTestId('mac-hand-record').textContent;
}

it('says that an act was done before a stop only when Atlas knows it', async () => {
  expect(await shows({ act: 'press', part: 'Send', became: 'changed' })).toContain('“Send” had already been pressed.');
  cleanup();
  expect(await shows({ act: 'press', part: 'Send', became: 'unknown' })).toContain('“Send” may already have been pressed.');
  cleanup();
  expect(await shows({ act: 'open', part: 'Notes', became: 'sent' })).toContain('“Notes” may already have been opened.');
});

it('keeps every step of the turn once it is over', async () => {
  const step = (n: number, part: string): HandStep => ({ n, act: 'press', part, text: null, what: null, became: 'changed' });
  await shows({ act: 'press', part: 'Send', became: 'changed' }, { steps: [step(1, 'To'), step(2, 'Send')] });
  expect(screen.getAllByRole('listitem').map((row) => row.textContent)).toEqual(['1Pressed “To”The screen changed', '2Pressed “Send”The screen changed']);
});

it('says how to allow it in macOS as long as the work waits for that, and not afterwards', async () => {
  const off = { steps: [], ending: { kind: 'permission-off' } } as const;
  await shows({ act: 'press', part: 'Send', became: 'sent' }, { ...off, steps: [] }, 'permission');
  expect(screen.getByTestId('mac-hand-permission-steps')).toBeTruthy();
  expect(screen.getByTestId('mac-hand-permission-ask')).toBeTruthy();
  cleanup();
  await shows({ act: 'press', part: 'Send', became: 'sent' }, { ...off, steps: [] });
  expect(screen.queryByTestId('mac-hand-permission-ask')).toBeNull();
});
