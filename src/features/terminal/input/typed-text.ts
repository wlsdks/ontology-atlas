/**
 * Text typed through a macOS input method, in WebKit.
 *
 * Korean 2-Set opens no composition: it inserts a syllable's first letter as ordinary text, then rewrites
 * that one character in place (`insertReplacementText`) as each further letter arrives. Japanese and
 * Chinese open a composition and end it with the chosen text. The terminal library loses the rewrites and
 * reads a composition back from its text field a task later, so this rule decides instead what is still
 * being written and what is finished and sent, once.
 *
 * WebKit sends the text before the key-down that made it, or after it, by version and input method; the
 * rule gives the same answer for both.
 */

/** What the text field under the terminal reported, reduced to what the rule reads. */
export type TypedTextEvent =
  | { readonly type: 'insert'; readonly text: string }
  | { readonly type: 'replace'; readonly text: string }
  | { readonly type: 'key'; readonly keyCode: number; readonly key: string; readonly modified: boolean }
  | { readonly type: 'key-press'; readonly key: string }
  | { readonly type: 'composition-update'; readonly text: string }
  | { readonly type: 'composition-end'; readonly text: string }
  | { readonly type: 'finish' };

export type TypedTextState = {
  /** The text still being written, not yet sent; empty when none. */
  readonly held: string;
  /** Who may still change it: a composition (Japanese, Chinese, accents) or the Korean rewrite. */
  readonly composing: boolean;
  /** The composition ended and the key that ended it may still arrive. */
  readonly endingKeyDue: boolean;
};

export type TypedTextStep = {
  readonly state: TypedTextState;
  /** Text to send now, before the event goes on; empty when none. */
  readonly send: string;
  /** Keep the event from every later rule and from the library, because this rule has handled it. */
  readonly swallow: boolean;
};

export const NOTHING_TYPED: TypedTextState = { held: '', composing: false, endingKeyDue: false };

/** The key code WebKit gives a key-down that the input method has used. */
export const INPUT_METHOD_KEY_CODE = 229;
/** What WebKitGTK calls every key the input method has used, before it says what the key wrote. */
const UNNAMED_KEY = 'Unidentified';
const BACKSPACE_KEY_CODE = 8;
/** Shift, Control, Alt, Caps Lock and the two Meta keys: pressing one alone finishes nothing. */
const MODIFIER_KEY_CODES = new Set([16, 17, 18, 20, 91, 93]);

/** One Hangul letter or syllable: the jamo blocks, compatibility jamo and the syllable block. */
const HANGUL_CHARACTER = /^[\u1100-\u11ff\u3130-\u318f\ua960-\ua97f\uac00-\ud7a3\ud7b0-\ud7ff]$/u;

function isHangulCharacter(text: string): boolean {
  return HANGUL_CHARACTER.test(text);
}

/**
 * What is finished and what the Korean input method may still rewrite. One event can carry a finished
 * syllable and the start of the next, so only the last character stays held.
 */
function splitHeld(text: string): { finished: string; held: string } {
  const characters = Array.from(text);
  const last = characters.at(-1) ?? '';
  if (!isHangulCharacter(last)) return { finished: text, held: '' };
  return { finished: characters.slice(0, -1).join(''), held: last };
}

const holding = (held: string): TypedTextState => ({ ...NOTHING_TYPED, held });
const pass = (state: TypedTextState): TypedTextStep => ({ state, send: '', swallow: false });

export function reduceTypedText(state: TypedTextState, event: TypedTextEvent): TypedTextStep {
  switch (event.type) {
    case 'composition-update':
      // A Korean syllable held when a composition opens is finished; earlier text of the same composition is not.
      return { state: { held: event.text, composing: true, endingKeyDue: false }, send: state.composing ? '' : state.held, swallow: true };
    case 'composition-end':
      return { state: { ...NOTHING_TYPED, endingKeyDue: true }, send: event.text, swallow: true };
    case 'insert': {
      if (state.composing) return pass(state);
      const { finished, held } = splitHeld(event.text);
      return { state: holding(held), send: state.held + finished, swallow: true };
    }
    case 'replace': {
      if (state.composing || !state.held) return pass(state);
      const { finished, held } = splitHeld(event.text);
      return { state: holding(held), send: finished, swallow: true };
    }
    case 'key-press':
      return { state, send: '', swallow: state.composing || isHangulCharacter(event.key) };
    case 'key':
      return keyStep(state, event);
    case 'finish':
      return { state: NOTHING_TYPED, send: state.held, swallow: false };
  }
}

function keyStep(state: TypedTextState, { keyCode, key, modified }: Extract<TypedTextEvent, { type: 'key' }>): TypedTextStep {
  const byInputMethod = keyCode === INPUT_METHOD_KEY_CODE;
  // Enter, Space, digits and arrows that choose a candidate, whichever side of the composition's end they come.
  if (state.composing) return { state, send: '', swallow: true };
  if (state.endingKeyDue && byInputMethod) return { state: NOTHING_TYPED, send: '', swallow: true };
  const settled = { ...state, endingKeyDue: false };
  // The letter arrives as text, before or after its key; the library must not send it for the key as well.
  if (!modified && isHangulCharacter(key)) return { state: settled, send: '', swallow: true };
  if (byInputMethod) return { state: settled, send: '', swallow: state.held !== '' || key === UNNAMED_KEY || (!modified && Array.from(key).length === 1) };
  if (MODIFIER_KEY_CODES.has(keyCode)) return pass(state);
  // Backspace on a lone letter reaches the page as a plain key; the program never had that letter.
  if (keyCode === BACKSPACE_KEY_CODE && !modified && state.held) return { state: NOTHING_TYPED, send: '', swallow: true };
  return { state: NOTHING_TYPED, send: state.held, swallow: false };
}
