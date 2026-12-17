/**
 * What a person types into the documents palette, drawn from a folder's own words so most queries
 * find something: Korean by initial consonants and by a syllable still being typed, English,
 * Japanese, Chinese, mixed scripts, punctuation, empty fields and very long ones. The same seed
 * draws the same queries.
 */
import { readFileSync } from 'node:fs';

import { createDraws } from '../folder-views/generated-folder.mjs';

/** The Korean initials and the words a folder without such text falls back to. */
const WORDS = JSON.parse(readFileSync(new URL('query-words.json', import.meta.url), 'utf8'));
const INITIALS = WORDS.initials;
const SYLLABLE_FIRST = 0xac00;
const SYLLABLE_LAST = 0xd7a3;
const isSyllable = (character) => {
  const code = character.codePointAt(0);
  return code >= SYLLABLE_FIRST && code <= SYLLABLE_LAST;
};
const initialOf = (syllable) => INITIALS[Math.floor((syllable.codePointAt(0) - SYLLABLE_FIRST) / 588)];
/** The syllable as it stands before its final consonant is typed. */
const withoutFinal = (syllable) => {
  const code = syllable.codePointAt(0) - SYLLABLE_FIRST;
  return String.fromCodePoint(SYLLABLE_FIRST + code - (code % 28));
};

const PUNCTUATION = [
  'co-op', 'order_flow', 'a.b', '(beta)', '[[', ']]', '#1', '#', '/', 'src/', '.md', '?', '\\', '*', '+', '$', '^', '|', '{}',
  '---', 'a  b', ' x ', '"quoted"', "it's", '→', '…', '·', 'C++', 'node.js', '[[src:', 'l12', '%', '&', '@', '~', '`code`',
];
const EMPTY = ['', ' ', '   ', '\t', '\n', ' \u3000 '];
const LATIN = /[A-Za-z][A-Za-z0-9]+/g;
const HAN = /[\u3400-\u9fff]+/gu;
const KANA = /[\u3040-\u30ff]+/gu;
const HANGUL = /[\uac00-\ud7a3]+/gu;

/** Every word of `texts` that matches `pattern`, without repeats, in first-seen order. */
function wordsOf(texts, pattern) {
  const seen = new Set();
  for (const text of texts) for (const word of text.match(pattern) ?? []) seen.add(word);
  return [...seen];
}

/** `count` queries over the folder whose names, summaries and bodies are `texts`. */
export function paletteQueries(seed, texts, count) {
  const draws = createDraws(seed);
  const latin = wordsOf(texts, LATIN);
  const han = wordsOf(texts, HAN);
  const kana = wordsOf(texts, KANA);
  const hangul = wordsOf(texts, HANGUL);
  const pick = (words, fallback) => (words.length > 0 ? draws.pick(words) : fallback);
  const cut = (word) => [...word].slice(0, 1 + draws.below([...word].length)).join('');
  const cased = (word) => draws.pick([word, word.toLowerCase(), word.toUpperCase(), `${word[0].toUpperCase()}${word.slice(1)}`]);
  const phrase = () => {
    const text = pick(texts.filter((one) => one.length > 20), 'Takes an order from the cart');
    const words = text.split(/\s+/).filter(Boolean);
    const from = draws.below(Math.max(1, words.length - 1));
    return words.slice(from, from + 2 + draws.below(3)).join(draws.pick([' ', '  ', ' ']));
  };
  const classes = [
    () => [...pick(hangul, WORDS.hangulPhrase)].filter(isSyllable).slice(0, 1 + draws.below(4)).map(initialOf).join(''),
    () => {
      const syllables = [...pick(hangul, WORDS.hangulWord)].filter(isSyllable);
      const at = draws.below(syllables.length);
      const typed = draws.chance(0.5) ? initialOf(syllables[at]) : withoutFinal(syllables[at]);
      return `${syllables.slice(0, at).join('')}${typed}`;
    },
    () => cut(pick(hangul, WORDS.hangulCut)),
    () => cased(pick(latin, 'order')),
    () => cut(pick(latin, 'refund').toLowerCase()),
    () => `${pick(latin, 'order')} ${pick(latin, 'cart')}`,
    () => phrase(),
    () => cut(pick(kana, WORDS.kanaWord)),
    () => cut(pick(han, WORDS.hanWord)),
    () => `${pick(latin, 'order')} ${pick(hangul, WORDS.hangulWord)}`,
    () => `${pick(han, WORDS.hanMixed)}${draws.chance(0.5) ? ' ' : ''}${pick(kana, WORDS.kanaParticle)}`,
    () => draws.pick(PUNCTUATION),
    () => draws.pick(EMPTY),
    () => pick(texts, 'Order').repeat(1 + draws.below(12)).slice(0, 200 + draws.below(1800)),
    () => `${draws.pick(['  ', ' ', ''])}${pick(latin, 'store')}${draws.pick(['  ', ' ', ''])}`,
  ];
  return Array.from({ length: count }, (_, at) => classes[at % classes.length]());
}
