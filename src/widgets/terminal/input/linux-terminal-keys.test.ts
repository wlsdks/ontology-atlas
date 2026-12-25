import { describe, expect, it } from 'vitest';

import { linuxKeyAct } from './linux-terminal-keys';
import type { TerminalKey } from './terminal-keys';

const SHELL = { readsModifiers: false };
const FULL_SCREEN = { readsModifiers: true };
const key = (code: string, held: Partial<TerminalKey> = {}): TerminalKey => ({ code, command: false, option: false, control: false, shift: false, ...held });
const CONTROL_SHIFT = { control: true, shift: true };

describe('linuxKeyAct', () => {
  it.each(['KeyC', 'KeyV', 'KeyF', 'KeyK', 'KeyB', 'KeyZ', 'KeyO', 'Comma', 'Semicolon'])('leaves Control+%s to the program', (code) => {
    expect(linuxKeyAct(key(code, { control: true }), SHELL)).toBeNull();
    expect(linuxKeyAct(key(code, { control: true }), FULL_SCREEN)).toBeNull();
  });

  it.each([
    ['KeyC', 'copy'],
    ['KeyF', 'find'],
    ['KeyK', 'clear'],
    ['Semicolon', 'leave'],
  ])('does with Control+Shift+%s what the terminal has for it, in every program', (code, type) => {
    expect(linuxKeyAct(key(code, CONTROL_SHIFT), SHELL)).toEqual({ type });
    expect(linuxKeyAct(key(code, CONTROL_SHIFT), FULL_SCREEN)).toEqual({ type });
  });

  it('leaves paste to the web view and the panels to the app', () => {
    for (const code of ['KeyV', 'KeyB']) expect(linuxKeyAct(key(code, CONTROL_SHIFT), SHELL)).toBeNull();
    expect(linuxKeyAct(key('KeyB', { ...CONTROL_SHIFT, option: true }), SHELL)).toBeNull();
  });

  it('changes the size of the text with Control and plus, minus and zero', () => {
    expect(linuxKeyAct(key('Equal', { control: true }), SHELL)).toEqual({ type: 'bigger' });
    expect(linuxKeyAct(key('Equal', CONTROL_SHIFT), SHELL)).toEqual({ type: 'bigger' });
    expect(linuxKeyAct(key('Minus', { control: true }), SHELL)).toEqual({ type: 'smaller' });
    expect(linuxKeyAct(key('Digit0', { control: true }), SHELL)).toEqual({ type: 'usual-size' });
  });

  it('goes to the ends of the output with Shift, and leaves them to a full-screen program', () => {
    expect(linuxKeyAct(key('Home', { shift: true }), SHELL)).toEqual({ type: 'scroll-top' });
    expect(linuxKeyAct(key('End', { shift: true }), SHELL)).toEqual({ type: 'scroll-bottom' });
    expect(linuxKeyAct(key('End', { shift: true }), FULL_SCREEN)).toBeNull();
  });

  it('moves by word and by line as on every system', () => {
    expect(linuxKeyAct(key('ArrowLeft', { control: true }), SHELL)).toEqual({ type: 'send', text: '\x1bb' });
    expect(linuxKeyAct(key('Home'), SHELL)).toEqual({ type: 'send', text: '\x01' });
  });
});
