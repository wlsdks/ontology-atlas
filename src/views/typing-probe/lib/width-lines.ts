/**
 * The fixed lines the column check writes, each with the column its cursor should end in. The
 * expected width counts a Hangul syllable, a Hangul jamo lead and an emoji presentation character as
 * two cells and everything else here as one, which is Unicode 11's East Asian Width for these
 * characters. Strings use escapes so the source stays ASCII.
 */

export type WidthLine = { label: string; text: string; informational?: boolean };

export const WIDTH_LINES: readonly WidthLine[] = [
  { label: 'Hangul words', text: '한글 테스트 입력' },
  { label: 'Emoji between ASCII', text: 'ok \u{1F600} \u{1F680} ✅ end' },
  { label: 'Mixed run', text: 'a가b\u{1F600}c힣d' },
  { label: 'Wide table, header', text: '| 이름     | 상태 | \u{1F680} |' },
  { label: 'Wide table, row', text: '| atlas    | 완료 | ✅ |' },
  { label: 'Wide table, rule', text: '|----------|------|----|' },
  { label: 'Family emoji (ZWJ), models differ', text: 'x\u{1F468}‍\u{1F469}‍\u{1F467}x', informational: true },
];

function cellWidth(codePoint: number): number {
  if (codePoint === 0x200d) return 0;
  if (codePoint >= 0x1100 && codePoint <= 0x115f) return 2;
  if (codePoint >= 0xac00 && codePoint <= 0xd7a3) return 2;
  if (codePoint === 0x2705) return 2;
  if (codePoint >= 0x1f300 && codePoint <= 0x1f64f) return 2;
  if (codePoint >= 0x1f680 && codePoint <= 0x1f6ff) return 2;
  return 1;
}

/** The column the cursor ends in after writing `text` from column 0. */
export function expectedColumn(text: string): number {
  let width = 0;
  for (const char of text) width += cellWidth(char.codePointAt(0) ?? 0);
  return width;
}
