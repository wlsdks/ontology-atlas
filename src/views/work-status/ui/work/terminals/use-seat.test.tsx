import { act, cleanup, render } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const link = vi.hoisted(() => ({ place: vi.fn(), focus: vi.fn(), picture: vi.fn(async () => null) }));
vi.mock('@/shared/lib/web-tab/tauri-web-tab', () => ({ webTabLink: link }));

import { useSeat } from './use-seat';

const PAGE = 7;
const RESTED_MS = 1000;

function Stage({ hasKeyboard }: { hasKeyboard: boolean }) {
  const stage = useRef<HTMLDivElement>(null);
  useSeat(stage, PAGE, hasKeyboard);
  return (
    <>
      <button type="button">menu</button>
      <input aria-label="address" />
      <div ref={stage} />
    </>
  );
}

const rest = () => act(() => vi.advanceTimersByTimeAsync(RESTED_MS));
const key = () => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true }));

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

it('gives the keyboard back to the page after a key of Atlas that put it nowhere, also where a closed menu had left the focus', async () => {
  const { getByText, rerender } = render(<Stage hasKeyboard />);
  getByText('menu').focus();
  await rest();
  expect(link.focus, 'the page has it').not.toHaveBeenCalled();
  key();
  rerender(<Stage hasKeyboard={false} />);
  await rest();
  expect(link.focus).toHaveBeenCalledExactlyOnceWith(PAGE);
});

it('leaves the keyboard with a field of Atlas that a key opened', async () => {
  const { getByLabelText, rerender } = render(<Stage hasKeyboard />);
  await rest();
  key();
  getByLabelText('address').focus();
  rerender(<Stage hasKeyboard={false} />);
  await rest();
  expect(link.focus).not.toHaveBeenCalled();
});

it('tells what hangs over the page that a press went into it', () => {
  const heard = vi.fn();
  document.addEventListener('pointerdown', heard);
  const { rerender } = render(<Stage hasKeyboard={false} />);
  expect(heard).not.toHaveBeenCalled();
  rerender(<Stage hasKeyboard />);
  expect(heard).toHaveBeenCalledOnce();
  document.removeEventListener('pointerdown', heard);
});
