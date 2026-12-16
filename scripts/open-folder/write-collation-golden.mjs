#!/usr/bin/env node
/**
 * Writes `src-tauri/crates/answer-format/tests/fixtures/korean-order.json`: names in the order a
 * JavaScript runtime's `Intl.Collator('ko')` gives them, which `tests/ko_collation_parity.rs`
 * asks of the Rust collator. The names are every pair of characters a file name mixes, and words
 * the vaults here use; a name equal to the one before it carries `=`. The Hanja are the 4,888 of
 * KS X 1001, which Korean text uses: the tables in Rust are Unicode 18's, which moved some
 * Simplified Chinese characters a runtime on Unicode 17 still lists elsewhere.
 *
 *   node scripts/open-folder/write-collation-golden.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createDraws } from './generated-vault.mjs';

const FIXTURE = new URL('../../src-tauri/crates/answer-format/tests/fixtures/korean-order.json', import.meta.url);
const WORDS = ['결제', '환불 정책', '가', '가가', '각', '갂', '힣', 'ㄱ', 'ㅏ', '漢字', '伽', '佳', '一', '中國', '日本語', 'あ', 'ア', 'ｱ', 'README', 'readme', 'résumé', 'resume', 'Résumé', 'Ångström', 'ß', 'ss', 'ﬁ', 'fi', 'æ', 'œ', 'ø', 'ł', 'İ', 'ı', 'i', 'Я', 'я', 'Ω', 'ω', 'א', 'ا', 'ไทย', 'हिन्दी', '①', '１', '1', '10', '2', '½', '€', '$', '₩', '🙂', '👨‍👩‍👧', '—', '–', '…'];
const MARKS = ['', ' ', '-', '_', '.', ',', '(', ')', '[', '&', '+', '#', '@', "'", '"', '!', '~', ' ', '　', '́', '‍', '·', '/'];

/** Rows 0xCA to 0xFD of EUC-KR, 94 characters each. */
const HANJA = [...new TextDecoder('euc-kr').decode(Uint8Array.from({ length: 52 * 94 * 2 }, (_, at) => (at % 2 === 0 ? 0xca + Math.floor(at / 188) : 0xa1 + (Math.floor(at / 2) % 94))))];

const draws = createDraws(51);
const names = new Set(WORDS);
for (const word of WORDS) for (const mark of MARKS) names.add(`${word}${mark}`).add(`a${mark}${word}`).add(`${word}${mark}b`);
for (let at = 0; at < 1500; at += 1) names.add(Array.from({ length: 1 + draws.below(4) }, () => draws.pick(WORDS) + draws.pick(MARKS)).join(''));
for (let at = 0; at < 1500; at += 1) names.add(Array.from({ length: 1 + draws.below(3) }, () => draws.pick([draws.pick(HANJA), ...[0xac00 + draws.below(11172), 0x20 + draws.below(0x250), 0x1100 + draws.below(0x100)].map((code) => String.fromCodePoint(code))])).join(''));

const collator = new Intl.Collator('ko');
const ordered = [...names].sort((a, b) => collator.compare(a, b) || (a < b ? -1 : 1));
mkdirSync(dirname(fileURLToPath(FIXTURE)), { recursive: true });
writeFileSync(FIXTURE, `${JSON.stringify(ordered.map((name, at) => (at > 0 && collator.compare(ordered[at - 1], name) === 0 ? ['=', name] : [name])), null, 0).replaceAll('],[', '],\n[')}\n`);
process.stdout.write(`${ordered.length} names, unicode ${process.versions.unicode}, icu ${process.versions.icu}\n`);
