import { cleanup, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { invokeOf } from '@/tests/helpers/fake-operations';

import failures from '../../../../messages/en/failures.json';
import macHandTalk from '../../../../messages/en/macHandTalk.json';
import type { HandAsk } from '../contract';
import { MacHandAsk } from './MacHandAsk';

const runtime = vi.hoisted(() => ({ invoke: vi.fn(), isEveryAppAllowed: false }));
vi.mock('../model/use-hand-state', () => ({ useHandState: () => ({ everyApp: { isAllowed: runtime.isEveryAppAllowed, isKept: true } }) }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true, invoke: runtime.invoke }));
beforeEach(() => void runtime.invoke.mockImplementation(invokeOf({ hand_app_icon: () => ({ png: null }) })));
afterEach(cleanup);

/** Once the letter that stands for the icon is there, nothing is still on its way. */
async function shows(unknownSignerPlace: string | null, { runsCode = false, asksEachAct = false, id = 'com.example.notes' } = {}) {
  const ask: HandAsk = { id: 'a1', conversation: 'c1', app: { id, name: 'Notes' }, agent: 'Claude Code', unknownSignerPlace, runsCode, askedAt: '2026-12-27T00:00:00.000Z', alsoRead: null };
  render(
    <IntlProvider locale="en" timeZone="UTC" messages={{ macHandTalk, failures }}>
      <MacHandAsk ask={ask} asksEachAct={asksEachAct} onAnswered={() => undefined} />
    </IntlProvider>,
  );
  await screen.findByText('N');
  return screen.queryByTestId('mac-hand-ask-unknown-signer');
}

it('names the identifier and the place of an app whose maker nobody vouches for, as any app can call itself Notes', async () => {
  expect((await shows('/Users/a/Applications/Notes.app'))?.textContent).toContain('com.example.notes, /Users/a/Applications/Notes.app');
  cleanup();
  expect(await shows(null)).toBeNull();
});

it('says of an app that can run any code what a yes gives away, and of no other', async () => {
  await shows(null, { runsCode: true });
  expect(screen.getByTestId('mac-hand-ask-runs-code').textContent).toBe(macHandTalk.ask.runsCode);
  cleanup();
  await shows(null);
  expect(screen.queryByTestId('mac-hand-ask-runs-code')).toBeNull();
});

it('names the identifier of every app that is not Apple’s own', async () => {
  await shows(null);
  expect(screen.getByTestId('mac-hand-ask-id').textContent).toContain('com.example.notes');
  cleanup();
  await shows(null, { id: 'com.apple.Notes' });
  expect(screen.queryByTestId('mac-hand-ask-id')).toBeNull();
});

it('does not say that no press is asked about where each one is', async () => {
  await shows(null, { asksEachAct: true });
  expect(screen.getByText(macHandTalk.ask.realAsked)).toBeTruthy();
  expect(screen.queryByText(macHandTalk.ask.real)).toBeNull();
});

it('names the switch for every app only where that would have spared the question', async () => {
  await shows(null);
  expect(screen.getByText(macHandTalk.ask.takeOffOrAllowAll)).toBeTruthy();
  for (const own of [{ place: null, more: { runsCode: true } }, { place: '/Users/a/Notes.app', more: {} }]) {
    cleanup();
    await shows(own.place, own.more);
    expect(screen.getByText(macHandTalk.ask.takeOff)).toBeTruthy();
  }
  cleanup();
  runtime.isEveryAppAllowed = true;
  await shows(null);
  runtime.isEveryAppAllowed = false;
  expect(screen.getByText(macHandTalk.ask.takeOff)).toBeTruthy();
});
