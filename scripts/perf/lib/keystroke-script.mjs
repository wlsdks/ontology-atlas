// The keystrokes a person types into the palette, for timing a search per keystroke: Latin letter
// by letter, Hangul key state by key state as a two-set IME shows it, then the initials.

// Hangul by numbers: syllable = 0xAC00 + (initial * 21 + vowel) * 28 + final.
const SYLLABLE_FIRST = 0xac00;
const SYLLABLE_LAST = 0xd7a3;
const INITIALS = [0x3131, 0x3132, 0x3134, 0x3137, 0x3138, 0x3139, 0x3141, 0x3142, 0x3143, 0x3145,
  0x3146, 0x3147, 0x3148, 0x3149, 0x314a, 0x314b, 0x314c, 0x314d, 0x314e];
const FINALS = [0, 0x3131, 0x3132, 0x3133, 0x3134, 0x3135, 0x3136, 0x3137, 0x3139, 0x313a, 0x313b,
  0x313c, 0x313d, 0x313e, 0x313f, 0x3140, 0x3141, 0x3142, 0x3144, 0x3145, 0x3146, 0x3147, 0x3148,
  0x314a, 0x314b, 0x314c, 0x314d, 0x314e];
// A compound vowel and its first key's vowel; a cluster final and its first key's final.
const VOWEL_FIRST = { 9: 8, 10: 8, 11: 8, 14: 13, 15: 13, 16: 13, 19: 18 };
const FINAL_FIRST = { 3: 1, 5: 4, 6: 4, 9: 8, 10: 8, 11: 8, 12: 8, 13: 8, 14: 8, 15: 8, 18: 17 };

/** The names the timing types: three Latin names, then the first six Hangul names of the vault. */
const LATIN_TYPED_NAMES = ['Order flow review', 'MCP tool server', 'staleness'];
const HANGUL_TYPED_NAME_COUNT = 6;

const syllable = (initial, vowel, final) => String.fromCharCode(SYLLABLE_FIRST + (initial * 21 + vowel) * 28 + final);

function isSyllable(character) {
  const code = character.charCodeAt(0);
  return code >= SYLLABLE_FIRST && code <= SYLLABLE_LAST;
}

function partsOf(character) {
  const index = character.charCodeAt(0) - SYLLABLE_FIRST;
  return { initial: Math.floor(index / 588), vowel: Math.floor(index / 28) % 21, final: index % 28 };
}

const hasHangul = (text) => /[가-힣]/.test(text);

/**
 * What a two-set IME shows while `character` is typed, the last state being the character: before
 * the next syllable's initial is typed, it sits as this one's final.
 */
export function typingStates(character, next) {
  if (!isSyllable(character)) return [character];
  const { initial, vowel, final } = partsOf(character);
  const states = [String.fromCharCode(INITIALS[initial])];
  if (VOWEL_FIRST[vowel] !== undefined) states.push(syllable(initial, VOWEL_FIRST[vowel], 0));
  states.push(syllable(initial, vowel, 0));
  if (final > 0 && FINAL_FIRST[final] !== undefined) states.push(syllable(initial, vowel, FINAL_FIRST[final]));
  if (final > 0) states.push(syllable(initial, vowel, final));
  else if (next && isSyllable(next)) {
    const borrowed = FINALS.indexOf(INITIALS[partsOf(next).initial]);
    if (borrowed > 0) states.push(syllable(initial, vowel, borrowed));
  }
  return states;
}

/** Every query the palette sees while `names` are typed in turn, each name's Hangul initials after it. */
export function keystrokeScript(names) {
  const keystrokes = [];
  for (const name of names) {
    const characters = [...name.normalize('NFC')];
    let typed = '';
    characters.forEach((character, index) => {
      for (const state of typingStates(character, characters[index + 1])) keystrokes.push(typed + state);
      typed += character;
    });
    if (hasHangul(typed)) {
      const initials = characters.filter((character) => character !== ' ')
        .map((character) => (isSyllable(character) ? String.fromCharCode(INITIALS[partsOf(character).initial]) : character));
      initials.forEach((_, index) => keystrokes.push(initials.slice(0, index + 1).join('')));
    }
  }
  return keystrokes;
}

/** The names a timing types over a vault whose names, in file order, are `vaultNames`. */
export function typedNames(vaultNames) {
  return [...LATIN_TYPED_NAMES, ...vaultNames.filter(hasHangul).slice(0, HANGUL_TYPED_NAME_COUNT)];
}
