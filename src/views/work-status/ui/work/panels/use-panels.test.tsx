import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { usePanels } from './use-panels';

function Desk() {
  const { open, press, listRef, resultRef, listButtonRef, resultButtonRef } = usePanels(true);
  return (
    <>
      <button ref={listButtonRef} onClick={() => press('list')}>list button</button>
      <button ref={resultButtonRef} onClick={() => press('result')}>result button</button>
      {open.list ? <nav ref={listRef}><button>row</button></nav> : null}
      <textarea aria-label="agent" />
      {open.result ? <aside ref={resultRef}><button>tab</button></aside> : null}
    </>
  );
}

const resizeTo = (width: number) => act(() => {
  window.innerWidth = width;
  window.dispatchEvent(new Event('resize'));
});
const seen = () => [screen.queryByText('row'), screen.queryByText('tab')].map(Boolean);

const runsOn = (platform: 'MacIntel' | 'Linux x86_64') => vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform);

beforeEach(() => {
  window.innerWidth = 1440;
  runsOn('MacIntel');
});
afterEach(() => {
  cleanup();
  localStorage.clear();
});

it('takes Command+B from a typing field in any keyboard layout, and leaves Control+B to the program', () => {
  render(<Desk />);
  const agent = screen.getByLabelText('agent');
  agent.focus();
  expect(fireEvent.keyDown(agent, { key: 'b', code: 'KeyB', ctrlKey: true })).toBe(true);
  expect(seen()).toEqual([true, true]);
  fireEvent.keyDown(agent, { key: 'ㅠ', code: 'KeyB', metaKey: true });
  expect(seen()).toEqual([false, true]);
  fireEvent.keyDown(agent, { key: '∫', code: 'KeyB', metaKey: true, altKey: true });
  expect(seen()).toEqual([false, false]);
  expect(agent).toHaveFocus();
});

it('takes Control+Shift+B on Linux, and leaves Control+B to the program', () => {
  runsOn('Linux x86_64');
  render(<Desk />);
  const agent = screen.getByLabelText('agent');
  agent.focus();
  fireEvent.keyDown(agent, { key: 'b', code: 'KeyB', ctrlKey: true });
  fireEvent.keyDown(agent, { key: 'b', code: 'KeyB', ctrlKey: true, altKey: true });
  expect(seen()).toEqual([true, true]);
  fireEvent.keyDown(agent, { key: 'ㅠ', code: 'KeyB', ctrlKey: true, shiftKey: true });
  expect(seen()).toEqual([false, true]);
  fireEvent.keyDown(agent, { key: 'B', code: 'KeyB', ctrlKey: true, shiftKey: true, altKey: true });
  expect(seen()).toEqual([false, false]);
});

it('hands the typing focus from a panel that folds to its button', () => {
  render(<Desk />);
  screen.getByText('row').focus();
  fireEvent.keyDown(document.activeElement!, { key: 'b', code: 'KeyB', metaKey: true });
  expect(screen.getByText('list button')).toHaveFocus();
});

it('folds the result as the window becomes too narrow for both, and brings it back with the room', () => {
  render(<Desk />);
  resizeTo(1287);
  expect(seen()).toEqual([true, false]);
  resizeTo(1288);
  expect(seen()).toEqual([true, true]);
});
