import { describe, expect, it } from 'vitest';

import { NO_HANGUL_HELD, reduceHangulInput, type HangulInputEvent } from './hangul-replacement-input';

const insert = (text: string): HangulInputEvent => ({ type: 'insert', text });
const replace = (text: string): HangulInputEvent => ({ type: 'replace', text });
const imeKey = (key: string): HangulInputEvent => ({ type: 'key', keyCode: 229, key, modified: false });
const key = (keyCode: number, keyName: string, modified = false): HangulInputEvent => ({ type: 'key', keyCode, key: keyName, modified });

/** What the terminal library itself sends for the plain keys these sequences use, when the rule lets it. */
const LIBRARY_BYTES: Record<number, string> = { 13: '\r', 32: ' ', 49: '1', 8: '\x7f' };

/** Every payload that reaches the program, in order: the rule's sends and the library's own. */
function payloads(events: readonly HangulInputEvent[]): string[] {
  let state = NO_HANGUL_HELD;
  const sent: string[] = [];
  for (const event of events) {
    const next = reduceHangulInput(state, event);
    if (next.send) sent.push(next.send);
    if (event.type === 'key' && !next.swallow && LIBRARY_BYTES[event.keyCode]) sent.push(LIBRARY_BYTES[event.keyCode]!);
    state = next.state;
  }
  return sent;
}

// Event orders as WebKit delivered them in the desktop window (input before its key-down).
const HAN = [insert('ㅎ'), imeKey('ㅎ'), replace('하'), imeKey('ㅏ'), replace('한'), imeKey('ㄴ')];
const HANGEUL_SPACE_IPRYEOK = [
  ...HAN,
  replace('한'), insert('ㄱ'), imeKey('ㄱ'), replace('그'), imeKey('ㅡ'), replace('글'), imeKey('ㄹ'),
  replace('글'), key(32, ' '),
  insert('ㅇ'), imeKey('ㅇ'), replace('이'), imeKey('ㅣ'), replace('입'), imeKey('ㅂ'),
  replace('입'), insert('ㄹ'), imeKey('ㄹ'), replace('려'), imeKey('ㅕ'), replace('력'), imeKey('ㄱ'),
];

describe('reduceHangulInput', () => {
  it('sends each finished syllable once, whole', () => {
    expect(payloads([...HANGEUL_SPACE_IPRYEOK, replace('력'), key(32, ' ')])).toEqual(['한', '글', ' ', '입', '력', ' ']);
  });

  it('holds the last syllable until something finishes it', () => {
    let state = NO_HANGUL_HELD;
    for (const event of HANGEUL_SPACE_IPRYEOK) state = reduceHangulInput(state, event).state;
    expect(state.held).toBe('력');
  });

  it('sends the syllable before Enter, then exactly one carriage return', () => {
    expect(payloads([...HAN, replace('한'), key(13, 'Enter')])).toEqual(['한', '\r']);
  });

  it('follows a final consonant that moves on to the next syllable', () => {
    expect(payloads([...HAN, replace('하'), insert('나'), imeKey('ㅏ'), replace('나'), key(32, ' ')])).toEqual(['하', '나', ' ']);
  });

  it('lets the input method take letters back, and drops a lone letter on Backspace without a delete', () => {
    const events = [...HAN, replace('하'), imeKey('Backspace'), replace('ㅎ'), imeKey('Backspace'), replace('ㅎ'), key(8, 'Backspace'), key(8, 'Backspace')];
    expect(payloads(events)).toEqual(['\x7f']);
  });

  it('sends the syllable before a digit typed while the Korean source is on', () => {
    expect(payloads([insert('ㅎ'), imeKey('ㅎ'), replace('하'), imeKey('ㅏ'), replace('하'), key(49, '1')])).toEqual(['하', '1']);
  });

  it('keeps the library from diffing the textarea on the input method key-down, even when the key comes first', () => {
    expect(reduceHangulInput(NO_HANGUL_HELD, imeKey('ㅎ')).swallow).toBe(true);
    expect(reduceHangulInput({ held: '하', composing: false }, imeKey('Backspace')).swallow).toBe(true);
    expect(reduceHangulInput(NO_HANGUL_HELD, imeKey('Backspace')).swallow).toBe(false);
  });

  it('does not finish a syllable on a modifier alone', () => {
    const step = reduceHangulInput({ held: '한', composing: false }, key(16, 'Shift'));
    expect(step).toEqual({ state: { held: '한', composing: false }, send: '', swallow: false });
  });

  it('sends the held syllable when the terminal loses focus', () => {
    expect(reduceHangulInput({ held: '한', composing: false }, { type: 'blur' }).send).toBe('한');
  });

  it('stands aside during a real composition and sends the held syllable before it', () => {
    const start = reduceHangulInput({ held: '한', composing: false }, { type: 'composition-start' });
    expect(start.send).toBe('한');
    const during = reduceHangulInput(start.state, insert('ㅎ'));
    expect(during).toEqual({ state: { held: '', composing: true }, send: '', swallow: false });
    expect(reduceHangulInput(during.state, { type: 'composition-end' }).state.composing).toBe(false);
  });

  it('leaves text that is not Hangul, and rewrites of text already sent, to the library', () => {
    expect(reduceHangulInput(NO_HANGUL_HELD, insert('a'))).toEqual({ state: NO_HANGUL_HELD, send: '', swallow: false });
    expect(reduceHangulInput(NO_HANGUL_HELD, replace('é')).swallow).toBe(false);
  });
});
