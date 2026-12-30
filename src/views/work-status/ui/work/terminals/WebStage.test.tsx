import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it, vi } from 'vitest';

import messages from '../../../../../../messages/en/workStatus.json';
import type { PageState } from '@/shared/contract/web-pages';

const webTabs = vi.hoisted(() => ({ go: vi.fn(async () => true), step: vi.fn(), focus: vi.fn() }));
vi.mock('../web-desk', () => ({ webTabs }));
vi.mock('./use-seat', () => ({ useSeat: () => null }));

import { WebStage } from './WebStage';

const STATE: PageState = { address: 'https://evil.test/', title: '', canGoBack: false, canGoForward: false, isLoading: false, hasKeyboard: false, trouble: null, refusedDownload: null };
const fieldRef = createRef<HTMLInputElement>();
const stage = (state: Partial<PageState> = {}) => (
  <IntlProvider locale="en" messages={{ workStatus: messages }}>
    <WebStage tab={{ id: 'web-1', page: 1, state: { ...STATE, ...state }, isOpening: false, refused: null, wentOutside: false }} terminals={[]} idPrefix="t" name="evil" fieldRef={fieldRef} />
  </IntlProvider>
);
const field = () => screen.getByTestId<HTMLInputElement>('work-browser-address');

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it('keeps what the person writes, and the typing focus, while the page changes its own address', () => {
  const { rerender } = render(stage());
  const first = field();
  act(() => first.focus());
  fireEvent.change(first, { target: { value: 'examp' } });
  rerender(stage({ address: 'https://evil.test/#1' }));
  rerender(stage({ address: 'https://evil.test/#2' }));
  expect(field()).toBe(first);
  expect(first).toHaveFocus();
  expect(first).toHaveValue('examp');
  fireEvent.keyDown(first, { key: 'Escape' });
  expect(first).toHaveValue('https://evil.test/#2');
});

it('follows the page while nothing is written, and keeps all of it selected under the focus', () => {
  const { rerender } = render(stage());
  act(() => field().focus());
  rerender(stage({ address: 'https://evil.test/next' }));
  expect(field()).toHaveValue('https://evil.test/next');
  expect([field().selectionStart, field().selectionEnd]).toEqual([0, 'https://evil.test/next'.length]);
});

it('names the page that stands while another is asked for, and says beside it which one is opening', async () => {
  const { rerender } = render(stage());
  const ask = async () => {
    fireEvent.change(field(), { target: { value: 'example.com' } });
    await act(async () => void fireEvent.keyDown(field(), { key: 'Enter' }));
    rerender(stage({ isLoading: true }));
    expect(field()).toHaveValue('https://evil.test/');
    expect(screen.getByRole('status')).toHaveTextContent('Opening example.com');
  };
  await ask();
  rerender(stage({ isLoading: false }));
  expect(screen.queryByRole('status'), 'it was stopped').toBeNull();
  await ask();
  rerender(stage({ isLoading: true, address: 'https://example.com/' }));
  expect(field()).toHaveValue('https://example.com/');
  expect(screen.queryByRole('status')).toBeNull();
});

it('goes on saying what opens when its load takes the place of another, and says it of no later one', async () => {
  vi.useFakeTimers();
  try {
    const { rerender } = render(stage());
    const ask = async (address: string) => {
      fireEvent.change(field(), { target: { value: address } });
      await act(async () => void fireEvent.keyDown(field(), { key: 'Enter' }));
    };
    const loads = (isLoading: boolean) => rerender(stage({ isLoading }));
    await ask('one.test');
    loads(true);
    await ask('two.test');
    loads(false);
    loads(true);
    expect(screen.getByRole('status')).toHaveTextContent('Opening two.test');
    loads(false);
    act(() => void vi.advanceTimersByTime(500));
    loads(true);
    expect(screen.queryByRole('status'), 'a link that was pressed later').toBeNull();
    await ask('three.test');
    expect(screen.getByRole('status')).toHaveTextContent('Opening three.test');
    fireEvent.click(screen.getByTestId('work-browser-stop'));
    expect(screen.queryByRole('status'), 'it was stopped').toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it('keeps an address that was refused, to be corrected', async () => {
  webTabs.go.mockResolvedValueOnce(false);
  const { rerender } = render(stage());
  fireEvent.change(field(), { target: { value: 'exampel' } });
  await act(async () => void fireEvent.keyDown(field(), { key: 'Enter' }));
  rerender(stage({ address: 'https://evil.test/#1' }));
  expect(field()).toHaveValue('exampel');
  expect(webTabs.focus).not.toHaveBeenCalled();
});

it('gives no keyboard to a page whose stage is gone by the time it opened', async () => {
  let answer: (isOpened: boolean) => void = () => undefined;
  webTabs.go.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  const { unmount } = render(stage());
  fireEvent.change(field(), { target: { value: 'example.com' } });
  fireEvent.keyDown(field(), { key: 'Enter' });
  unmount();
  await act(async () => answer(true));
  expect(webTabs.focus).not.toHaveBeenCalled();
});

it('offers the person\'s own browser for a file of the web alone', () => {
  const { rerender } = render(stage({ refusedDownload: 'https://evil.test/a.csv' }));
  const strip = () => screen.getByTestId('work-browser-download');
  expect(strip().querySelector('button')).not.toBeNull();
  rerender(stage({ refusedDownload: 'blob:https://evil.test/1' }));
  expect(strip().querySelector('button')).toBeNull();
});
