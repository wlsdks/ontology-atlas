/**
 * Korean typed in WebKit on macOS. The system Korean input method opens no composition there: it inserts a
 * syllable's first letter as ordinary text, then rewrites that one character in place
 * (`insertReplacementText`) as each further letter arrives, and its key-downs carry key code 229. The
 * terminal library sends inserted text only, so the rewrites were lost. This rule holds the syllable being
 * rewritten and says when it is finished and must be sent, once.
 */

/** What the textarea under the terminal reported, reduced to what the rule reads. */
export type HangulInputEvent =
  | { readonly type: 'insert'; readonly text: string }
  | { readonly type: 'replace'; readonly text: string }
  | { readonly type: 'key'; readonly keyCode: number; readonly key: string; readonly modified: boolean }
  | { readonly type: 'composition-start' }
  | { readonly type: 'composition-end' }
  | { readonly type: 'blur' };

export type HangulInputState = {
  /** The syllable still being rewritten, not yet sent; empty when none. */
  readonly held: string;
  /** A real composition is open (another input method); the rule stands aside until it ends. */
  readonly composing: boolean;
};

export type HangulInputStep = {
  readonly state: HangulInputState;
  /** Text to send now, before the terminal handles the event; empty when none. */
  readonly send: string;
  /** Keep the terminal library from handling the event, because the rule has handled it. */
  readonly swallow: boolean;
};

export const NO_HANGUL_HELD: HangulInputState = { held: '', composing: false };

const INPUT_METHOD_KEY_CODE = 229;
const BACKSPACE_KEY_CODE = 8;
/** Shift, Control, Alt, Caps Lock and the two Meta keys: pressing one alone finishes nothing. */
const MODIFIER_KEY_CODES = new Set([16, 17, 18, 20, 91, 93]);

/** One Hangul letter or syllable: the jamo blocks, compatibility jamo and the syllable block. */
const HANGUL_CHARACTER = /^[ᄀ-ᇿ㄰-㆏ꥠ-꥿가-힯ힰ-퟿]$/u;

export function isHangulCharacter(text: string): boolean {
  return HANGUL_CHARACTER.test(text);
}

function step(state: HangulInputState, send: string, swallow: boolean): HangulInputStep {
  return { state, send, swallow };
}

export function reduceHangulInput(state: HangulInputState, event: HangulInputEvent): HangulInputStep {
  if (event.type === 'composition-start') return step({ held: '', composing: true }, state.held, false);
  if (event.type === 'composition-end') return step({ ...state, composing: false }, '', false);
  if (state.composing) return step(state, '', false);
  switch (event.type) {
    case 'insert':
      // A new letter that the input method may still rewrite starts the next syllable; the held one is final.
      if (isHangulCharacter(event.text)) return step({ ...state, held: event.text }, state.held, true);
      return step({ ...state, held: '' }, state.held, false);
    case 'replace':
      if (!state.held) return step(state, '', false);
      return step({ ...state, held: event.text }, '', true);
    case 'key':
      // The input method's own keys: the text arrives as input, before or after the key; the library must not
      // diff the textarea for it again.
      if (event.keyCode === INPUT_METHOD_KEY_CODE) return step(state, '', state.held !== '' || isHangulCharacter(event.key));
      if (MODIFIER_KEY_CODES.has(event.keyCode)) return step(state, '', false);
      // Backspace on a lone letter reaches the page as a plain key; the program never had that letter.
      if (event.keyCode === BACKSPACE_KEY_CODE && !event.modified && state.held) return step({ ...state, held: '' }, '', true);
      return step({ ...state, held: '' }, state.held, false);
    case 'blur':
      return step({ ...state, held: '' }, state.held, false);
  }
}
