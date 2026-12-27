import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { chatSendKey } from '../preferences/agent-default-preferences';
import { sendsMessage } from './sends-message';

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

function sent(press: { isComposing?: boolean; keyCode?: number; shiftKey?: boolean; metaKey?: boolean; ctrlKey?: boolean; key?: string }): boolean {
  let answer = false;
  const { unmount } = render(<textarea onKeyDown={(event) => { answer = sendsMessage(event); }} />);
  fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter', ...press });
  unmount();
  return answer;
}

it('sends with Enter, and breaks the line with Shift', () => {
  expect(sent({})).toBe(true);
  expect(sent({ shiftKey: true })).toBe(false);
  expect(sent({ key: 'a' })).toBe(false);
});

it.each([['MacIntel', 'metaKey', 'ctrlKey'], ['Win32', 'ctrlKey', 'metaKey']] as const)('on %s sends with the command key alone once that is chosen', (platform, command, other) => {
  vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform);
  chatSendKey.write('command-enter');
  expect(sent({})).toBe(false);
  expect(sent({ [other]: true })).toBe(false);
  expect(sent({ [command]: true })).toBe(true);
});

it.each(['enter', 'command-enter'] as const)('never sends with the Enter that finishes a syllable, with %s', (key) => {
  vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
  chatSendKey.write(key);
  for (const command of [false, true]) {
    expect(sent({ metaKey: command, isComposing: true })).toBe(false);
    expect(sent({ metaKey: command, keyCode: 229 })).toBe(false);
  }
});
