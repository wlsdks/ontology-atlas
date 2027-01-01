import { createTranslator } from 'use-intl';
import { expect, it } from 'vitest';

import en from '../../../../../messages/en.json';
import ko from '../../../../../messages/ko.json';

import { BIG_OUTPUT_PROPOSAL } from './improve-state.fixture';
import { weekText, type ImproveT } from './improve-text';

it.each([
  ['a part of the whole as a share', 0.14, 'used 14% of the context', '맥락의 14%를'],
  ['a part past the whole as how many times it is', 2.84, 'used 2.8× the context', '맥락의 2.8배를'],
])('says %s', (_what, share, inEnglish, inKorean) => {
  const proposal = { ...BIG_OUTPUT_PROPOSAL, cost: { ...BIG_OUTPUT_PROPOSAL.cost, share } };
  const t = createTranslator({ locale: 'en', messages: en, namespace: 'harnessImprove' }) as ImproveT;
  const tKo = createTranslator({ locale: 'ko', messages: ko, namespace: 'harnessImprove' }) as ImproveT;
  expect(weekText(t, proposal, 'en')).toContain(inEnglish);
  expect(weekText(tKo, proposal, 'ko')).toContain(inKorean);
});
