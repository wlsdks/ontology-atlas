import { createTranslator } from 'use-intl';
import { describe, expect, it } from 'vitest';

import en from '../../../../messages/en.json';
import ko from '../../../../messages/ko.json';
import { citationWords, citedFileName, citedSourcePaths, ownSourceOf } from './citation-words';
import type { LibraryTranslate } from './passage-label';

const inKorean = createTranslator({ locale: 'ko', messages: ko, namespace: 'library' }) as unknown as LibraryTranslate;
const inEnglish = createTranslator({ locale: 'en', messages: en, namespace: 'library' }) as unknown as LibraryTranslate;
const own = 'sources/환불-규정-2026-09.md';
const other = 'sources/환불-규정-2026-03.md';
const words = (path: string, anchor?: string, near: Partial<Parameters<typeof citationWords>[1]> = {}, t = inKorean) =>
  citationWords({ path, anchor }, { ownSource: null, directlyAfter: null, cited: [], ...near }, t);

describe('what a citation says', () => {
  it("names the page's own source as the original, and any other file by its name", () => {
    expect(words(own, 'l7', { ownSource: own })).toBe('원본 7행');
    expect(words(own.normalize('NFD'), 'l7', { ownSource: own })).toBe('원본 7행');
    expect(words(other, 'l7', { ownSource: own })).toBe('환불 규정 2026-03, 7행');
    expect(words('sources/refund-policy-2026-03.md', 'l7', {}, inEnglish)).toBe('refund policy 2026-03, line 7');
    expect(words(own, 'l7', { ownSource: own }, inEnglish)).toBe('original, line 7');
  });

  it('gives the place alone only directly after a citation of the same file', () => {
    expect(words(other, 'l4', { directlyAfter: other })).toBe('4행');
    expect(words(own, 'l4', { ownSource: own, directlyAfter: own })).toBe('4행');
    expect(words(other, 'l4', { directlyAfter: own })).toBe('환불 규정 2026-03, 4행');
  });

  it('calls a spreadsheet row a row, and a whole file by its name alone', () => {
    expect(words('sources/월별-환불.csv', 'r6')).toBe('월별 환불, 6행');
    expect(words('sources/monthly-refunds.csv', 'r6', {}, inEnglish)).toBe('monthly refunds, row 6');
    expect(words(other)).toBe('환불 규정 2026-03');
    expect(words(own, undefined, { ownSource: own })).toBe('원본');
  });
});

describe("a cited file's name", () => {
  it('drops the extension and reads the marks between words as spaces, not those inside a number', () => {
    expect(citedFileName('sources/a_b-c 2026-03.txt', [])).toBe('a b c 2026-03');
    expect(citedFileName('sources/release v1.2', [])).toBe('release v1.2');
    expect(citedFileName('sources/-.md', [])).toBe('-');
  });

  it('keeps the extension when another cited file has the name in another format', () => {
    const cited = ['sources/plan.md', 'sources/plan.pdf'];
    expect(cited.map((path) => citedFileName(path, cited))).toEqual(['plan.md', 'plan.pdf']);
  });

  it('leads with the folders that tell two files of one name apart', () => {
    const cited = ['sources/2025/plan.md', 'sources/2026/plan.md', 'sources/plan.md'];
    expect(cited.map((path) => citedFileName(path, cited))).toEqual(['2025/plan', '2026/plan', 'sources/plan']);
  });
});

it("finds a page's own source by its name, and none for an answer", () => {
  expect(ownSourceOf('wiki/환불-규정-2026-09', [other, own])).toBe(own);
  expect(ownSourceOf('wiki/환불-규정-2026-09'.normalize('NFD'), own)).toBe(own);
  expect(ownSourceOf('wiki/answers/2026-12-23-refunds', [own])).toBeNull();
  expect(ownSourceOf('wiki/refunds', undefined)).toBeNull();
});

it('lists each file a text cites once', () => {
  expect(citedSourcePaths(`A [[src:${own}#l3]] [[src:${other}|label]]. B [[src:${own}#l4]] [[wiki/x]]`)).toEqual([own, other]);
});
