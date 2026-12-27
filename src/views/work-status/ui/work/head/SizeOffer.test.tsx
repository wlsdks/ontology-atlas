import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it, vi } from 'vitest';

import type { OpenTerminal } from '@/features/terminal';
import { terminalTextSize } from '@/shared/lib/preferences/terminal-preferences';
import en from '@/messages/en.json';

import { SizeOffer } from './SizeOffer';

/** A terminal that keeps to the kept size until its own is changed, as an open one does. */
function terminalWith(): { terminal: OpenTerminal; press: (size: number) => void; type: () => void } {
  let size = terminalTextSize.read();
  const [resized, typed] = [new Set<() => void>(), new Set<() => void>()];
  const listen = (all: Set<() => void>) => (listener: () => void) => (all.add(listener), () => void all.delete(listener));
  terminalTextSize.subscribe(() => { size = terminalTextSize.read(); });
  return {
    terminal: { textSize: () => size, setTextSize: (next: number) => { size = next; }, onResizedText: listen(resized), onKeyTyped: listen(typed) } as Partial<OpenTerminal> as OpenTerminal,
    press: (next) => act(() => { size = next; resized.forEach((listener) => listener()); }),
    type: () => act(() => typed.forEach((listener) => listener())),
  };
}

const offer = (agent: OpenTerminal | null) => <IntlProvider locale="en" messages={en}><SizeOffer agent={agent} plain={null} /></IntlProvider>;
const said = () => screen.queryByRole('status')?.textContent ?? null;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});

it('gives every terminal the size at a press, and at Undo leaves it to the one it was made in', () => {
  const { terminal, press } = terminalWith();
  render(offer(terminal));
  press(15);
  press(16);
  expect(said()).toContain('16 px in this terminal only');
  expect(terminalTextSize.read()).toBe(14);
  fireEvent.click(screen.getByRole('button', { name: 'Use in every terminal' }));
  expect(said()).toContain('Every terminal is 16 px now.');
  expect(terminalTextSize.read()).toBe(16);
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  expect(terminalTextSize.read()).toBe(14);
  expect(terminal.textSize()).toBe(16);
  expect(said()).toContain('16 px in this terminal only');
});

it('leaves at the next key, back at the kept size, and once its terminal is out of sight', () => {
  const { terminal, press, type } = terminalWith();
  const { rerender } = render(offer(terminal));
  press(15);
  type();
  expect(said()).toBeNull();
  press(16);
  press(14);
  expect(said()).toBeNull();
  press(15);
  rerender(offer(null));
  rerender(offer(terminal));
  expect(said()).toBeNull();
});

it('says so where the size could not be kept, and the press stays to try again', () => {
  const { terminal, press } = terminalWith();
  render(offer(terminal));
  press(16);
  const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
  fireEvent.click(screen.getByRole('button', { name: 'Use in every terminal' }));
  expect(said()).toContain('could not be saved');
  full.mockRestore();
  fireEvent.click(screen.getByRole('button', { name: 'Use in every terminal' }));
  expect(terminalTextSize.read()).toBe(16);
});
