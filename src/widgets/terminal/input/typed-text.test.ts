import { describe, expect, it } from 'vitest';

import { NOTHING_TYPED, reduceTypedText, type TypedTextEvent, type TypedTextState } from './typed-text';

const insert = (text: string): TypedTextEvent => ({ type: 'insert', text });
const replace = (text: string): TypedTextEvent => ({ type: 'replace', text });
const update = (text: string): TypedTextEvent => ({ type: 'composition-update', text });
const end = (text: string): TypedTextEvent => ({ type: 'composition-end', text });
const finish: TypedTextEvent = { type: 'finish' };
const imeKey = (key: string): TypedTextEvent => ({ type: 'key', keyCode: 229, key, modified: false });
const key = (keyCode: number, keyName: string, modified = false): TypedTextEvent => ({ type: 'key', keyCode, key: keyName, modified });

/** What the terminal library itself sends for a key-down the rule lets through. */
function libraryBytes(keyCode: number, keyName: string): string {
  const named: Record<number, string> = { 13: '\r', 8: '\x7f', 27: '\x1b' };
  if (keyCode === 229) return '';
  return named[keyCode] ?? (Array.from(keyName).length === 1 ? keyName : '');
}

function play(events: readonly TypedTextEvent[]): { sent: string[]; state: TypedTextState } {
  let state = NOTHING_TYPED;
  const sent: string[] = [];
  for (const event of events) {
    const next = reduceTypedText(state, event);
    if (next.send) sent.push(next.send);
    if (event.type === 'key' && !next.swallow) {
      const bytes = libraryBytes(event.keyCode, event.key);
      if (bytes) sent.push(bytes);
    }
    state = next.state;
  }
  return { sent, state };
}

const payloads = (events: readonly TypedTextEvent[]) => play(events).sent;

// Event orders as WebKit delivered them in the desktop window (text before its key-down).
const HAN = [insert('ㅎ'), imeKey('ㅎ'), replace('하'), imeKey('ㅏ'), replace('한'), imeKey('ㄴ')];
const HANGEUL_SPACE_IPRYEOK = [
  ...HAN,
  replace('한'), insert('ㄱ'), imeKey('ㄱ'), replace('그'), imeKey('ㅡ'), replace('글'), imeKey('ㄹ'),
  replace('글'), key(32, ' '),
  insert('ㅇ'), imeKey('ㅇ'), replace('이'), imeKey('ㅣ'), replace('입'), imeKey('ㅂ'),
  replace('입'), insert('ㄹ'), imeKey('ㄹ'), replace('려'), imeKey('ㅕ'), replace('력'), imeKey('ㄱ'),
];

describe('Korean, rewritten in place', () => {
  it('sends each finished syllable once, whole, and holds the last', () => {
    const { sent, state } = play(HANGEUL_SPACE_IPRYEOK);
    expect(sent).toEqual(['한', '글', ' ', '입']);
    expect(state.held).toBe('력');
  });

  it('gives the same bytes when WebKit sends the key-down first, with its real key code', () => {
    const letter = (keyCode: number, jamo: string, text: TypedTextEvent) => [key(keyCode, jamo), { type: 'key-press', key: jamo } as const, text];
    const events = [
      ...letter(71, 'ㅎ', insert('ㅎ')), ...letter(75, 'ㅏ', replace('하')), ...letter(83, 'ㄴ', replace('한')),
      ...letter(82, 'ㄱ', insert('ㄱ')), ...letter(77, 'ㅡ', replace('그')), ...letter(70, 'ㄹ', replace('글')),
      key(32, ' '), key(13, 'Enter'),
    ];
    expect(payloads(events)).toEqual(['한', '글', ' ', '\r']);
  });

  it('sends the syllable before Enter, then exactly one carriage return', () => {
    expect(payloads([...HAN, replace('한'), key(13, 'Enter')])).toEqual(['한', '\r']);
  });

  it('follows a final consonant that moves on to the next syllable, in two events or in one', () => {
    expect(payloads([...HAN, replace('하'), insert('나'), imeKey('ㅏ'), replace('나'), key(32, ' ')])).toEqual(['하', '나', ' ']);
    expect(payloads([...HAN, replace('하나'), imeKey('ㅏ'), replace('난'), imeKey('ㄴ'), key(32, ' ')])).toEqual(['하', '난', ' ']);
  });

  it('sends whole syllables inserted at once and holds only the last', () => {
    expect(payloads([insert('안녕'), replace('녀'), key(32, ' ')])).toEqual(['안', '녀', ' ']);
  });

  it('sends the first syllable after a space whose key is still down', () => {
    expect(payloads([...HAN, key(32, ' '), insert('ㄱ'), imeKey('ㄱ'), replace('가'), imeKey('ㅏ'), key(13, 'Enter')])).toEqual(['한', ' ', '가', '\r']);
  });

  it('lets the input method take letters back, and drops a lone letter on Backspace without a delete', () => {
    const events = [...HAN, replace('하'), imeKey('Backspace'), replace('ㅎ'), imeKey('Backspace'), replace('ㅎ'), key(8, 'Backspace'), key(8, 'Backspace')];
    expect(payloads(events)).toEqual(['\x7f']);
  });

  it('sends the syllable before a digit typed while the Korean source is on', () => {
    expect(payloads([insert('ㅎ'), imeKey('ㅎ'), replace('하'), imeKey('ㅏ'), replace('하'), key(49, '1')])).toEqual(['하', '1']);
  });

  it('does not finish a syllable on a modifier alone, and finishes it when the terminal is left', () => {
    expect(play([...HAN, key(16, 'Shift')]).state.held).toBe('한');
    expect(payloads([...HAN, key(16, 'Shift'), finish])).toEqual(['한']);
  });

  it('leaves a rewrite of text already sent to the library', () => {
    expect(reduceTypedText(NOTHING_TYPED, replace('é'))).toEqual({ state: NOTHING_TYPED, send: '', swallow: false });
  });
});

/**
 * Sequences from WebKit's source, read 2026-12-24: `Editor::setComposition` (start, update and an end that
 * carries the chosen text), `EventHandler::internalKeyEvent` (key code 229 for a key the input method used)
 * and `WebViewImpl::interpretKeyEvent` (which of the two orders).
 */
describe('Japanese and Chinese, composed', () => {
  const NIHONGO = [update('n'), imeKey('n'), update('に'), imeKey('i'), update('にほんご'), imeKey('o'), update('日本語'), imeKey(' ')];

  it.each([
    ['Enter', 'Enter'],
    ['Space', ' '],
    ['a digit', '1'],
  ])('sends the chosen candidate and not the %s that chose it', (_name, chooser) => {
    expect(payloads([...NIHONGO, end('日本語'), imeKey(chooser)])).toEqual(['日本語']);
    expect(payloads([imeKey('n'), update('に'), imeKey(' '), update('日本語'), imeKey(chooser), end('日本語')])).toEqual(['日本語']);
  });

  it('sends the Enter pressed after the one that chose, in either order', () => {
    expect(payloads([...NIHONGO, end('日本語'), imeKey('Enter'), key(13, 'Enter')])).toEqual(['日本語', '\r']);
    expect(payloads([update('日本語'), imeKey('Enter'), end('日本語'), key(13, 'Enter')])).toEqual(['日本語', '\r']);
  });

  it('keeps arrows and Escape inside the composition', () => {
    expect(payloads([update('に'), imeKey('ArrowDown'), imeKey('ArrowLeft'), end(''), imeKey('Escape')])).toEqual([]);
  });

  it('goes straight on to the next composition', () => {
    expect(payloads([update('你'), end('你'), update('h'), imeKey('h'), update('好'), end('好'), imeKey('2')])).toEqual(['你', '好']);
  });

  it('sends full-width punctuation typed without a composition once, even while the last key is still down', () => {
    expect(payloads([key(65, 'a'), insert('，'), imeKey(',')])).toEqual(['a', '，']);
    expect(payloads([imeKey(','), insert('，')])).toEqual(['，']);
  });

  it('holds no syllable of Chinese or Japanese back, as only Korean is rewritten', () => {
    expect(play([insert('。')]).state).toEqual(NOTHING_TYPED);
  });

  it('sends a held Korean syllable before a composition opens', () => {
    expect(payloads([...HAN, update('n'), end('ん')])).toEqual(['한', 'ん']);
  });
});

// Event order as WebKitGTK 2.52 delivered it with fcitx5's Korean input method.
describe('Korean on Linux, composed', () => {
  const used: TypedTextEvent = { type: 'key', keyCode: 229, key: 'Unidentified', modified: false };
  const HA = [used, update(''), update('ㅎ'), used, update('하')];

  it('keeps every key the input method used from the library, which would send the letter as well', () => {
    const steps = [used, { ...used, modified: true }].map((event) => reduceTypedText(NOTHING_TYPED, event));
    expect(steps.map((step) => step.swallow)).toEqual([true, true]);
  });

  it('sends the syllable a next one follows, and the one before a space, once each', () => {
    const HASE = [...HA, used, update('핫'), used, end('하'), used, update(''), update('세')];
    expect(payloads([...HASE, used, end('세'), key(32, ' ')])).toEqual(['하', '세', ' ']);
  });

  it('sends the syllable before the Enter that ends it', () => {
    expect(payloads([...HA, used, end('하'), key(13, 'Enter')])).toEqual(['하', '\r']);
  });
});
