import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef, useSyncExternalStore } from 'react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import messages from '../../../../../../messages/en/workStatus.json';
import type { PageState } from '@/shared/contract/web-pages';

type Hears = (pages: ReadonlyMap<number, PageState>) => void;
const said = vi.hoisted(() => ({ hears: null as unknown }));
const link = vi.hoisted(() => ({
  open: vi.fn(async () => 1), listen: (hears: unknown) => void (said.hears = hears), go: vi.fn<() => Promise<'not-an-address' | null>>(async () => null),
  step: vi.fn(), place: vi.fn(), focus: vi.fn(), picture: vi.fn(async () => null), close: vi.fn(), openInOwnBrowser: vi.fn(),
}));
vi.mock('@/shared/lib/web-tab/tauri-web-tab', () => ({ webTabLink: link, pagesStandInAtlas: () => true }));
vi.mock('./use-seat', () => ({ useSeat: () => null }));

import { webTabs } from '../web-desk';
import { WebStage } from './WebStage';

const STATE: PageState = { address: 'https://evil.test/', title: '', canGoBack: false, canGoForward: false, isLoading: false, hasKeyboard: false, trouble: null, refusedDownload: null };
const PLACE = 'task a';
const fieldRef = createRef<HTMLInputElement>();
function Stage() {
  const { tabs } = useSyncExternalStore(webTabs.subscribe, () => webTabs.of(PLACE));
  return <WebStage tab={tabs[0]!} terminals={[]} idPrefix="t" name="evil" fieldRef={fieldRef} />;
}
const draw = () => render(<IntlProvider locale="en" messages={{ workStatus: messages }}><Stage /></IntlProvider>);
/** What the page of the tab says of itself. */
const says = (state: Partial<PageState> = {}) => act(() => (said.hears as Hears)(new Map([[1, { ...STATE, ...state }]])));
const field = () => screen.getByTestId<HTMLInputElement>('work-browser-address');
const ask = async (address: string) => {
  fireEvent.change(field(), { target: { value: address } });
  await act(async () => void fireEvent.keyDown(field(), { key: 'Enter' }));
};

beforeEach(async () => {
  webTabs.closeAll(PLACE);
  webTabs.add(PLACE);
  await webTabs.go(webTabs.of(PLACE).tabs[0]!.id, 'evil.test', { x: 0, y: 0, width: 8, height: 6, radius: 0, holes: [] });
  says();
});

afterEach(() => {
  cleanup();
  for (const did of [link.go, link.step, link.focus, link.openInOwnBrowser]) did.mockClear();
});

it('keeps what the person writes, and the typing focus, while the page changes its own address', () => {
  draw();
  const first = field();
  act(() => first.focus());
  fireEvent.change(first, { target: { value: 'examp' } });
  says({ address: 'https://evil.test/#1' });
  says({ address: 'https://evil.test/#2' });
  expect(field()).toBe(first);
  expect(first).toHaveFocus();
  expect(first).toHaveValue('examp');
  fireEvent.keyDown(first, { key: 'Escape' });
  expect(first).toHaveValue('https://evil.test/#2');
});

it('follows the page while nothing is written, and keeps all of it selected under the focus', () => {
  draw();
  act(() => field().focus());
  says({ address: 'https://evil.test/next' });
  expect(field()).toHaveValue('https://evil.test/next');
  expect([field().selectionStart, field().selectionEnd]).toEqual([0, 'https://evil.test/next'.length]);
});

it('names the page that stands while another is asked for, and says beside it which one is opening', async () => {
  draw();
  const asks = async () => {
    await ask('example.com');
    says({ isLoading: true });
    expect(field()).toHaveValue('https://evil.test/');
    expect(screen.getByRole('status')).toHaveTextContent('Opening example.com');
  };
  await asks();
  says({ isLoading: false });
  expect(screen.queryByRole('status'), 'it was stopped').toBeNull();
  await asks();
  says({ isLoading: true, address: 'https://example.com/' });
  expect(field()).toHaveValue('https://example.com/');
  expect(screen.queryByRole('status')).toBeNull();
});

it('goes on saying what opens when its load takes the place of another, and says it of no later one', async () => {
  vi.useFakeTimers();
  try {
    draw();
    const loads = (isLoading: boolean) => says({ isLoading });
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

it('gives the address back for the field where a page that does not answer is stopped', async () => {
  draw();
  await ask('localhost:4872/hang');
  says({ isLoading: true });
  fireEvent.click(screen.getByTestId('work-browser-stop'));
  says({ isLoading: false });
  expect(field()).toHaveValue('localhost:4872/hang');
  fireEvent.keyDown(field(), { key: 'Escape' });
  expect(field()).toHaveValue('https://evil.test/');
});

it('still says what opens after the person was on another screen', async () => {
  const { unmount } = draw();
  await ask('localhost:4872/hang');
  says({ isLoading: true });
  unmount();
  draw();
  expect(screen.getByRole('status')).toHaveTextContent('Opening localhost:4872/hang');
});

it('keeps an address that was refused, to be corrected', async () => {
  link.go.mockResolvedValueOnce('not-an-address');
  draw();
  fireEvent.change(field(), { target: { value: 'exampel' } });
  await act(async () => void fireEvent.keyDown(field(), { key: 'Enter' }));
  says({ address: 'https://evil.test/#1' });
  expect(field()).toHaveValue('exampel');
  expect(link.focus).not.toHaveBeenCalled();
});

it('gives no keyboard to a page whose stage is gone by the time it opened', async () => {
  let answer: (refused: null) => void = () => undefined;
  link.go.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  const { unmount } = draw();
  fireEvent.change(field(), { target: { value: 'example.com' } });
  fireEvent.keyDown(field(), { key: 'Enter' });
  unmount();
  await act(async () => answer(null));
  expect(link.focus).not.toHaveBeenCalled();
});

it('offers the person\'s own browser for a file of the web alone', () => {
  draw();
  says({ refusedDownload: 'https://evil.test/a.csv' });
  const strip = () => screen.getByTestId('work-browser-download');
  expect(strip().querySelector('button')).not.toBeNull();
  says({ refusedDownload: 'blob:https://evil.test/1' });
  expect(strip().querySelector('button')).toBeNull();
});
