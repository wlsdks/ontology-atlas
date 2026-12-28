import { describe, expect, it } from 'vitest';

import type { VaultDoc } from '@/entities/docs-vault';

import { foundBy, isOrdered, missedKinds, wholeSentences } from './repeated-fixes-kinds';

const hash = (digit: string) => digit.repeat(40);
const doc = (name: string, frontmatter: Record<string, unknown>) =>
  ({ path: `repeated-fixes/${name}.md`, slug: `repeated-fixes/${name}`, title: name, frontmatter }) as unknown as VaultDoc;
const kind = (name: string, fixes: unknown) => doc(name, { repeated_fixes_schema: 'repeated-fixes/v1', fixes });
const overview = (order: unknown) => doc('overview', { repeated_fixes_schema: 'repeated-fixes-overview/v1', found_by: 'Codex', order });

describe('missedKinds', () => {
  it('follows the overview, then puts pages it does not name by how often they came back', () => {
    const docs = [
      kind('rare', [hash('1')]),
      kind('often', [hash('1'), hash('2')]),
      kind('worst', [hash('3')]),
      doc('checkout', { kind: 'capability' }),
      overview(['gone', 'worst']),
    ];
    expect(missedKinds(docs).map(({ title }) => title)).toEqual(['worst', 'often', 'rare']);
  });

  it('counts a fix once, and nothing that is no full hash', () => {
    expect(missedKinds([kind('a', [hash('a'), hash('a'), 'abc1234', 7, 'b'.repeat(64)])])[0].times).toBe(2);
    expect(missedKinds([kind('a', 'not a list')])[0].times).toBe(0);
  });

  it('lists the pages of a look that stopped before its overview', () => {
    const docs = [kind('a', [hash('1')])];
    expect(missedKinds(docs)).toHaveLength(1);
    expect(foundBy(docs)).toBeNull();
    expect(isOrdered(docs)).toBe(false);
    expect(foundBy([overview([])])).toBe('Codex');
    expect(isOrdered([overview(['a'])])).toBe(true);
  });
});

describe('foundBy', () => {
  it('lets no name reorder or outgrow the sentence it joins', () => {
    const named = (found_by: unknown) => foundBy([doc('overview', { repeated_fixes_schema: 'repeated-fixes-overview/v1', found_by })]);
    expect(named('Co\u202edex\n')).toBe('Codex');
    expect(named('x'.repeat(61))).toBeNull();
    expect(named(7)).toBeNull();
  });
});

describe('wholeSentences', () => {
  it.each([
    ['One. Two. Thr…', 'One. Two.'],
    ['一つ目。二つ目。三つ…', '一つ目。二つ目。'],
    ['One. Two.', 'One. Two.'],
    ['No end in si…', 'No end in si…'],
    ['Version 2.18 br…', 'Version 2.18 br…'],
  ])('reads %s as %s', (excerpt, shown) => expect(wholeSentences(excerpt)).toBe(shown));
});
