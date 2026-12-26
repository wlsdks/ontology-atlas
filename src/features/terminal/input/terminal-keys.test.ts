import { describe, expect, it } from 'vitest';

import { controlCharacter, macKeyAct, type TerminalKey } from './terminal-keys';

const key = (code: string, held: Partial<TerminalKey> = {}): TerminalKey => ({ code, command: false, option: false, control: false, shift: false, ...held });
const shell = { readsModifiers: false };
const editor = { readsModifiers: true };

describe('macKeyAct', () => {
  it('moves and erases by line with Command', () => {
    expect(macKeyAct(key('ArrowLeft', { command: true }), shell)).toEqual({ type: 'send', text: '\x01' });
    expect(macKeyAct(key('ArrowRight', { command: true }), shell)).toEqual({ type: 'send', text: '\x05' });
    expect(macKeyAct(key('Backspace', { command: true }), shell)).toEqual({ type: 'send', text: '\x15' });
    expect(macKeyAct(key('KeyZ', { command: true }), shell)).toEqual({ type: 'send', text: '\x1f' });
  });

  it('moves and erases by word with Option, in a full-screen program too', () => {
    for (const program of [shell, editor]) {
      expect(macKeyAct(key('ArrowLeft', { option: true }), program)).toEqual({ type: 'send', text: '\x1bb' });
      expect(macKeyAct(key('Backspace', { option: true }), program)).toEqual({ type: 'send', text: '\x1b\x7f' });
    }
  });

  it('leaves copy, paste, select all and plain typing to the app and the library', () => {
    for (const code of ['KeyC', 'KeyV', 'KeyA', 'KeyQ', 'KeyW']) expect(macKeyAct(key(code, { command: true }), shell)).toBeNull();
    for (const code of ['KeyA', 'ArrowLeft', 'Backspace', 'Enter']) expect(macKeyAct(key(code), shell)).toBeNull();
    expect(macKeyAct(key('KeyZ', { command: true, shift: true }), shell)).toBeNull();
    expect(macKeyAct(key('KeyA', { option: true }), shell)).toBeNull();
  });

  it('types no leftover characters into a shell line, and leaves modified arrows to a program that reads them', () => {
    expect(macKeyAct(key('ArrowLeft', { shift: true }), shell)).toEqual({ type: 'send', text: '\x1b[D' });
    expect(macKeyAct(key('ArrowUp', { option: true }), shell)).toEqual({ type: 'send', text: '\x1b[A' });
    expect(macKeyAct(key('ArrowLeft', { shift: true }), editor)).toBeNull();
    expect(macKeyAct(key('Home'), shell)).toEqual({ type: 'send', text: '\x01' });
    expect(macKeyAct(key('Home'), editor)).toBeNull();
  });

  it('sends a full-screen program Home and End, never the control characters it reads as commands', () => {
    expect(macKeyAct(key('ArrowLeft', { command: true }), editor)).toEqual({ type: 'send', text: '\x1b[H' });
    expect(macKeyAct(key('ArrowRight', { command: true }), { ...editor, applicationCursor: true })).toEqual({ type: 'send', text: '\x1bOF' });
    expect(macKeyAct(key('Delete', { option: true }), editor)).toBeNull();
    expect(macKeyAct(key('Delete', { option: true }), shell)).toEqual({ type: 'send', text: '\x1bd' });
  });

  it('reads Option with B, F or D as a word command only where the layout types a sign', () => {
    expect(macKeyAct(key('KeyB', { option: true, character: '∫' }), shell)).toEqual({ type: 'send', text: '\x1bb' });
    expect(macKeyAct(key('KeyF', { option: true, character: '[' }), shell)).toBeNull();
  });

  it('leaves the terminal with Command and semicolon, in a full-screen program too', () => {
    for (const program of [shell, editor]) expect(macKeyAct(key('Semicolon', { command: true }), program)).toEqual({ type: 'leave' });
  });

  it('reads Control with a letter by the physical key', () => {
    expect(controlCharacter(key('KeyC', { control: true }))).toBe('\x03');
    expect(controlCharacter(key('KeyC'))).toBeNull();
    expect(controlCharacter(key('KeyC', { control: true, command: true }))).toBeNull();
  });
});
