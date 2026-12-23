import { render } from '@testing-library/react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { createTranslator } from 'use-intl';
import { describe, expect, it } from 'vitest';

import ko from '../../../../messages/ko.json';
import { sourceCitations } from './citation-tree';
import type { LibraryTranslate } from './passage-label';
import { rewriteWikilinks } from './source-citation';

const t = createTranslator({ locale: 'ko', messages: ko, namespace: 'library' }) as unknown as LibraryTranslate;
const own = '[[src:sources/규정.md#l7]]';
const other = '[[src:sources/회의록-2026-10-06.md#l5]]';

/** What the reader draws, with a citation written `‹words›` and each piece that keeps to one line in `{}`. */
function drawn(markdown: string, options: Partial<Parameters<typeof sourceCitations>[0]> = {}) {
  const { container, unmount } = render(
    <ReactMarkdown
      remarkPlugins={[remarkGfm, () => sourceCitations({ ownSource: 'sources/규정.md', t, ...options })]}
      components={{
        a: ({ children, href }) => (href?.startsWith('?wikilink=src') ? <i>‹{children}›</i> : <a href={href}>{children}</a>),
        span: ({ children }) => <span>{'{'}{children}{'}'}</span>,
      }}
    >
      {rewriteWikilinks(markdown)}
    </ReactMarkdown>,
  );
  const words = container.textContent!.trim().replace(/\u00a0/gu, '_');
  unmount();
  return words;
}

describe('a citation in its sentence', () => {
  it('keeps to one line with the last word before it, and leaves the words after it alone', () => {
    expect(drawn(`신청할 수 있다. ${own}`)).toBe('신청할 수 {있다.‹원본_7행›}');
    expect(drawn(`신청할 수 있다. ${own} 그 결과는 없다.`)).toBe('신청할 수 {있다.‹원본_7행›} 그 결과는 없다.');
  });

  it('gives the name up directly after one of the same file, never across words', () => {
    expect(drawn(`확인했다. ${other} [[src:sources/회의록-2026-10-06.md#l6]]\n${own}`))
      .toBe('{확인했다.‹회의록_2026-10-06,_5행›} ‹6행› ‹원본_7행›');
    expect(drawn(`하나 ${other} 둘 ${other}`)).toBe('{하나‹회의록_2026-10-06,_5행›} {둘‹회의록_2026-10-06,_5행›}');
  });

  it('holds the mark that closes the sentence behind it', () => {
    expect(drawn(`복원된다 ${own} ${other}.`)).toBe('{복원된다‹원본_7행›} {‹회의록_2026-10-06,_5행›.}');
    expect(drawn(`복원된다 ${own}, 그리고`)).toBe('{복원된다‹원본_7행›,} 그리고');
  });

  it('does not join a long word, and lets a long citation wrap at its spaces', () => {
    expect(drawn(`https://example.com/refunds ${own}`)).toBe('https://example.com/refunds‹원본_7행›');
    expect(drawn('끝. [[src:sources/2026년-하반기-온라인-스토어-환불-및-교환-처리-기준-개정안.md#l128]]'))
      .toBe('끝. ‹2026년 하반기 온라인 스토어 환불 및 교환 처리 기준 개정안, 128행›');
  });

  it('takes the last word out of emphasis, and stands alone where no word is before it', () => {
    expect(drawn(`**먼저 돌려주지 않는다.** ${own}`)).toBe('먼저 돌려주지 {않는다.‹원본_7행›}');
    expect(drawn(own)).toBe('‹원본_7행›');
    expect(drawn(`[[wiki/a|배송 안내]] ${own}`)).toBe('배송 안내‹원본_7행›');
  });

  it('is the same in a heading, a quotation and a table cell', () => {
    expect(drawn(`## 기한은 14일 ${own}`)).toBe('기한은 {14일‹원본_7행›}');
    expect(drawn(`> 기한은 14일 ${own}`)).toBe('기한은 {14일‹원본_7행›}');
    expect(drawn(`| 기한 |\n| --- |\n| 14일 ${own} |`)).toContain('{14일‹원본_7행›}');
  });

  it('leaves a sentence one piece of text for a reader that marks a searched phrase in it', () => {
    expect(drawn(`신청할 수 있다. ${own}`, { keepsWithWord: false })).toBe('신청할 수 있다. ‹원본_7행›');
  });

  it("keeps an author's own label, and tells apart a file cited elsewhere in the text", () => {
    expect(drawn('확인했다. [[src:sources/회의록-2026-10-06.md#l5|10월 회의]]')).toBe('{확인했다.‹10월_회의›}');
    expect(drawn('매출 [[src:sources/표.csv#r2]]', { citedElsewhere: ['sources/표.pdf'] })).toBe('{매출‹표.csv,_2행›}');
  });
});
