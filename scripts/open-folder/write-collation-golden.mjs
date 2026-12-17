#!/usr/bin/env node
/**
 * Writes `src-tauri/crates/answer-format/tests/fixtures/order-<language>.json`: names in the order
 * a JavaScript runtime's `Intl.Collator` gives them in each language of the app, which
 * `tests/ko_collation_parity.rs` asks of the Rust collators. The names mix the characters a file
 * name mixes, words the vaults here use, the Han characters of the language's own national
 * standard and rare ones of every plane; a name equal to the one before it carries `=`.
 *
 * The tables in Rust are Unicode 18's. Against Node 24.16 (Unicode 17), 12 neighbouring pairs of
 * the 101,996 unified ideographs differ in `en`, `ko` and `ja`, old characters placed by radical and
 * stroke anew, and 103 in `zh`, where the pinyin order changed; none is newly assigned.
 *
 *   node scripts/open-folder/write-collation-golden.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { createDraws } from './generated-vault.mjs';

const FIXTURES = new URL('../../src-tauri/crates/answer-format/tests/fixtures/', import.meta.url);
const WORDS = ['\u{ACB0}\u{C81C}', '\u{D658}\u{BD88} \u{C815}\u{CC45}', '\u{AC00}', '\u{AC00}\u{AC00}', '\u{AC01}', '\u{AC02}', '\u{D7A3}', '\u{3131}', '\u{314F}', '\u{6F22}\u{5B57}', '\u{4F3D}', '\u{4F73}', '\u{4E00}', '\u{4E2D}\u{570B}', '\u{65E5}\u{672C}\u{8A9E}', '\u{3042}', '\u{30A2}', '\u{FF71}', 'README', 'readme', 'résumé', 'resume', 'Résumé', 'Ångström', 'ß', 'ss', 'ﬁ', 'fi', 'æ', 'œ', 'ø', 'ł', 'İ', 'ı', 'i', 'Я', 'я', 'Ω', 'ω', 'א', 'ا', 'ไทย', 'हिन्दी', '①', '１', '1', '10', '2', '½', '€', '$', '₩', '🙂', '👨‍👩‍👧', '—', '–', '…'];
const MARKS = ['', ' ', '-', '_', '.', ',', '(', ')', '[', '&', '+', '#', '@', "'", '"', '!', '~', ' ', '　', '́', '‍', '·', '/'];

/** The characters of rows `first` to `last` of a national standard, 94 a row. */
function standard(encoding, first, last) {
  const rows = last - first + 1;
  const bytes = Uint8Array.from({ length: rows * 94 * 2 }, (_, at) => (at % 2 === 0 ? first + Math.floor(at / 188) : 0xa1 + (Math.floor(at / 2) % 94)));
  return [...new TextDecoder(encoding).decode(bytes)].filter((character) => /\p{Unified_Ideograph}/u.test(character));
}

/** The Han characters a language's own text uses: KS X 1001, JIS X 0208 and GB 2312's first level. */
const HAN = { ko: standard('euc-kr', 0xca, 0xfd), ja: standard('euc-jp', 0xb0, 0xf4), zh: standard('gbk', 0xb0, 0xd7) };
/** Where the blocks of Extension A, B, C and G begin, and how many of each are drawn from. */
const RARE = [[0x3400, 6582], [0x20000, 42711], [0x2a700, 4149], [0x30000, 4939]];

const draws = createDraws(51);
const pickRare = () => {
  const [first, count] = draws.pick(RARE);
  return first + draws.below(count);
};

function names(language) {
  const names = new Set(WORDS);
  if (language === 'ko') for (const word of WORDS) for (const mark of MARKS) names.add(`${word}${mark}`).add(`a${mark}${word}`).add(`${word}${mark}b`);
  const han = HAN[language] ?? HAN.ko;
  for (let at = 0; at < 1500; at += 1) names.add(Array.from({ length: 1 + draws.below(4) }, () => draws.pick(WORDS) + draws.pick(MARKS)).join(''));
  for (let at = 0; at < 1500; at += 1) names.add(Array.from({ length: 1 + draws.below(3) }, () => draws.pick([draws.pick(han), ...[pickRare(), 0xac00 + draws.below(11172), 0x20 + draws.below(0x250), 0x1100 + draws.below(0x100)].map((code) => String.fromCodePoint(code))])).join(''));
  return [...names];
}

mkdirSync(fileURLToPath(FIXTURES), { recursive: true });
for (const language of ['en', 'ko', 'ja', 'zh']) {
  const collator = new Intl.Collator(language);
  const ordered = names(language).sort((a, b) => collator.compare(a, b) || (a < b ? -1 : 1));
  const rows = ordered.map((name, at) => (at > 0 && collator.compare(ordered[at - 1], name) === 0 ? ['=', name] : [name]));
  writeFileSync(new URL(`order-${language}.json`, FIXTURES), `${JSON.stringify(rows).replaceAll('],[', '],\n[')}\n`);
  process.stdout.write(`${language}: ${ordered.length} names, unicode ${process.versions.unicode}, icu ${process.versions.icu}\n`);
}
