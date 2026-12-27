import { act, cleanup, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import failures from '../../../../messages/en/failures.json';
import macHand from '../../../../messages/en/macHand.json';
import macHandTalk from '../../../../messages/en/macHandTalk.json';
import type { HandState } from '../model/fold-hand-state';
import { MacHandSwitch } from './MacHandSwitch';

const off = (isKept: boolean | null, isOn = false) => {
  const state: HandState = { isOffered: true, switch: { isOn, isKept, stopped: null }, control: { isShown: true, hasKeys: false }, isListAddedTo: true, trouble: null, permission: 'allowed', everyApp: { isAllowed: false, isKept: true }, picks: [], asks: [], atWork: [], records: [] };
  return (
    <IntlProvider locale="en" timeZone="UTC" messages={{ macHand, macHandTalk, failures }}>
      <MacHandSwitch state={state} />
    </IntlProvider>
  );
};
const isSaidNotKept = () => screen.queryByTestId('mac-hand-switch-not-kept') !== null;

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('says that Off is not kept once the disk has not answered for three seconds', () => {
  const { rerender } = render(off(null));
  act(() => vi.advanceTimersByTime(2900));
  expect(isSaidNotKept()).toBe(false);
  act(() => vi.advanceTimersByTime(200));
  expect(isSaidNotKept()).toBe(true);
  rerender(off(true));
  expect(isSaidNotKept()).toBe(false);
});

it('leaves what was said standing while the disk is asked again', () => {
  const { rerender } = render(off(false));
  rerender(off(null));
  expect(isSaidNotKept()).toBe(true);
  rerender(off(true));
  expect(isSaidNotKept()).toBe(false);
});

it('says that On is not kept in words of its own', () => {
  const { rerender } = render(off(false, true));
  expect(screen.getByTestId('mac-hand-switch-not-kept').textContent).toContain(macHand.switch.onNotKept);
  rerender(off(true, true));
  expect(isSaidNotKept()).toBe(false);
});
