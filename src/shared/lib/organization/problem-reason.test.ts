import { createTranslator } from 'use-intl';
import { describe, expect, it } from 'vitest';

import en from '../../../../messages/en.json';
import ja from '../../../../messages/ja.json';
import ko from '../../../../messages/ko.json';
import zh from '../../../../messages/zh.json';
import { problemReasonCounts, problemReasonKey } from './problem-reason';

const english = createTranslator({ locale: 'en', messages: en, namespace: 'organization' }) as unknown as (key: string, values?: Record<string, string>) => string;
const MEASURE_CODES = [
  'measure-not-on-goal', 'measure-value', 'measure-without-name', 'measure-too-long', 'measure-value-not-a-number',
  'unit-not-on-measure', 'sample-not-on-reading', 'judged-not-on-target', 'bad-sample', 'bad-date:judged',
];
/** Why an agent's write is refused; the conversation says these, a folder's read never finds them. */
const REFUSAL_CODES = ['ruling-changed', 'reading-changed', 'mine-changed', 'current-unreadable', 'outside-organization', 'deliverable-kind-key'];
const ORDER_CODES = ['then-across-processes', 'then-with-own-process', 'part-of-ring', 'then-to-itself', 'part-of-itself', 'if-not-on-then', 'bad-if'];

describe('a problem code in words', () => {
  it('says each measure code in a sentence of its own, never the general one', () => {
    const sentences = MEASURE_CODES.map((code) => english(problemReasonKey(code), { key: 'judged' }));
    expect(new Set(sentences).size).toBe(MEASURE_CODES.length);
    expect(sentences).not.toContain(english('problems.other'));
  });

  it('says each code of a step\'s order and condition in a sentence of its own, never the general one', () => {
    const sentences = ORDER_CODES.map((code) => english(problemReasonKey(code)));
    expect(new Set(sentences).size).toBe(ORDER_CODES.length);
    expect(sentences).not.toContain(english('problems.other'));
  });

  it('says each reason a write is refused in a sentence of its own, never the general one', () => {
    const sentences = REFUSAL_CODES.map((code) => english(problemReasonKey(code)));
    expect(new Set(sentences).size).toBe(REFUSAL_CODES.length);
    expect(sentences).not.toContain(english('problems.other'));
  });

  it('reads a date key other than judged by the general date sentence, and an unknown code as the general one', () => {
    expect(problemReasonKey('bad-date:since')).toBe('problems.badDate');
    expect(problemReasonKey('bad-date:judged')).toBe('problems.badJudged');
    expect(problemReasonKey('not-a-code')).toBe('problems.other');
  });
});

describe('the words of a step\'s order', () => {
  const locales = { en, ko, ja, zh };

  it('names then and changes as relations, and says each by hand, in every locale', () => {
    for (const [locale, messages] of Object.entries(locales)) {
      const words = createTranslator({ locale, messages, namespace: 'organization' }) as unknown as (key: string, values?: Record<string, string>) => string;
      for (const says of ['part_of', 'then', 'changes']) {
        expect(words(`relations.${says}`), `${locale} relations.${says}`).not.toBe(`organization.relations.${says}`);
        expect(words(`map.hand.says.${says}`, { from: 'A', to: 'B' }), `${locale} map.hand.says.${says}`).toMatch(/A[\s\S]*B|B[\s\S]*A/u);
      }
    }
    expect(en.organization.relations.then).not.toBe(en.organization.relations.changes);
    expect(ko.organization.relations.then).toBe('다음 단계');
    expect(ko.organization.relations.changes).toBe('바꾸려는 업무');
  });

  it('says part_of in words as true of a step in its process as of a unit in a unit', () => {
    // The label is looked up by `says` alone, so a step's document and the Map's hand form show
    // these same words for a work: none of them may call the process an organization.
    const organizationWord = { en: /organi[sz]ation/iu, ko: /조직/u, ja: /組織/u, zh: /组织/u };
    for (const [locale, messages] of Object.entries(locales)) {
      const forbidden = organizationWord[locale as keyof typeof organizationWord];
      expect(messages.organization.relations.part_of, `${locale} relations.part_of`).not.toMatch(forbidden);
      expect(messages.organization.map.hand.says.part_of, `${locale} map.hand.says.part_of`).not.toMatch(forbidden);
    }
  });

  it('counts each reason apart, so one unreadable file is not the reason of every record', () => {
    const problems = ['unreadable', 'target-missing', 'missing-field:title', 'target-missing', 'missing-field:summary'].map((code) => ({ where: 'a', code, detail: '' }));
    expect(problemReasonCounts(problems)).toEqual([
      { code: 'target-missing', count: 2 }, { code: 'unreadable', count: 1 }, { code: 'missing-field:title', count: 1 }, { code: 'missing-field:summary', count: 1 },
    ]);
  });
});
