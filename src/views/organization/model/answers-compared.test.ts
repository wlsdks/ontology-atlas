import { describe, expect, it } from 'vitest';

import type { OverviewAnswer, OverviewClaim } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { answerInQuote, answersFitAcross, answersStandLarge, claimRows, comparedAnswers } from './answers-compared';
import { claim } from './organization-overview.fixture';

const answer = (words: string, claims: OverviewClaim[], standing = true) => ({ answer: words, to: null, standing, retired: null, claims }) as OverviewAnswer;
const on = (when: string, partial: Partial<OverviewClaim> = {}) => claim({ when, ...partial });
const TODAY = '2026-12-25';

describe('the answers of one place, side by side', () => {
  it('stand in the order each was first given, whatever order the file has', () => {
    const answers = comparedAnswers([answer('Tuesday', [on('2026-07-08')]), answer('Monday', [on('2026-07-12'), on('2026-07-06')]), answer('Friday', [on('2026-07-01')], false)], TODAY);
    expect(answers.map((each) => each.answer.answer)).toEqual(['Monday', 'Tuesday']);
  });

  it('leave out a claim that was ruled out or has ended', () => {
    const [only] = comparedAnswers([answer('Monday', [on('2026-07-06'), on('2026-07-07', { ruledOut: '2026-12-01' }), on('2026-07-08', { until: '2026-08-01' }), on('2026-07-09', { until: '2027-01-01' })])], TODAY);
    expect(only!.claims.map(({ when }) => when)).toEqual(['2026-07-06', '2026-07-09']);
  });

  it('draw every claim oldest first, and of more than four keep the newest of each answer', () => {
    const answers = comparedAnswers([answer('Monday', [on('2026-01-01'), on('2026-02-01')]), answer('Tuesday', ['03', '04', '05', '06'].map((month) => on(`2026-${month}-01`)))], TODAY);
    const { rows, earlier } = claimRows(answers);
    expect(rows.map(({ claim: { when } }) => when)).toEqual(['2026-01-01', '2026-02-01', '2026-03-01', '2026-04-01', '2026-05-01', '2026-06-01']);
    expect([...earlier].map(({ claim: { when } }) => when)).toEqual(['2026-01-01', '2026-03-01']);
    expect(claimRows(answers.slice(1)).earlier.size).toBe(0);
  });

  it('stand large while they are short, and across while each has its room', () => {
    expect(answersStandLarge(['월요일', '화요일'])).toBe(true);
    expect(answersStandLarge(['가'.repeat(12)])).toBe(true);
    expect(answersStandLarge(['가'.repeat(13)])).toBe(false);
    expect(answersStandLarge(['1', '2', '3', '4'])).toBe(false);
    expect(answersFitAcross(2, 544)).toBe(true);
    expect(answersFitAcross(2, 543)).toBe(false);
    expect(answersFitAcross(5, 4000)).toBe(false);
  });
});

describe('the answer in its quote', () => {
  it('is marked where the quote says it, whatever its case or its Unicode form', () => {
    expect(answerInQuote('We order on MONDAY.', ['Monday'])).toEqual(['We order on ', 'MONDAY', '.']);
    expect(answerInQuote('우리는 화요일에 넣는다'.normalize('NFD'), ['화요일'])).toEqual(['우리는 ', '화요일', '에 넣는다']);
  });

  it('is never a part of a longer figure', () => {
    expect(answerInQuote('It took 12 days, then 2 days.', ['2 days'])).toEqual(['It took 12 days, then ', '2 days', '.']);
    expect(answerInQuote('About 2,000 or 2.5', ['2'])).toBeNull();
    expect(answerInQuote('At most 300.', ['300'])).toEqual(['At most ', '300', '.']);
  });
});
