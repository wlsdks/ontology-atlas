import { createTranslator } from 'use-intl/core';
import { describe, expect, it } from 'vitest';

import en from '../../../../messages/en.json';
import ko from '../../../../messages/ko.json';
import type { WorkDecision } from '@/shared/contract/vault';
import type { ChangeGroup, ChangeGroupKind } from '@/shared/lib/agent-activity/turn-changes';
import { decisionSentence, problemSentence, turnSentence } from './change-copy';

type Say = Parameters<typeof turnSentence>[0];
const say = {
  en: createTranslator({ locale: 'en', messages: en, namespace: 'agentActivity' }) as unknown as Say,
  ko: createTranslator({ locale: 'ko', messages: ko, namespace: 'agentActivity' }) as unknown as Say,
};
const turn = (counts: Partial<Record<ChangeGroupKind, number>>, concepts = 3) => ({
  groups: Object.entries(counts).map(([kind, count]) => ({ kind, count, lines: [] }) as unknown as ChangeGroup),
  concepts: Array.from({ length: concepts }, (_, index) => ({ slug: `c${index}`, count: 1 })),
});

describe('what a turn did, in one line', () => {
  it('never tells ten removed and nine rewritten relations as edited concepts', () => {
    const cleanUp = turn({ relationsRemoved: 10, relationsReworded: 8, relationsChanged: 1, conceptsEdited: 1 });
    expect(turnSentence(say.ko, cleanUp)).toBe('관계 10개 지움, 9개 고침');
    expect(turnSentence(say.en, cleanUp)).toBe('10 relations removed, 9 edited');
  });

  it('says one edited concept without a number, and counts several', () => {
    expect(turnSentence(say.ko, turn({ conceptsEdited: 1 }, 1))).toBe('내용 고침');
    expect(turnSentence(say.ko, turn({ conceptsEdited: 2 }, 2))).toBe('개념 2개 고침');
    expect(turnSentence(say.en, turn({ conceptsAdded: 46, relationsAdded: 3 }))).toBe('46 concepts added');
  });
});

describe('what came of a write the person was asked about', () => {
  const decided = (overrides: Partial<WorkDecision>) => ({ decision: 'allowed', appliedWithoutReview: false, items: 4, result: 'completed', ...overrides }) as WorkDecision;

  it('never reads an automatic pass as the person allowing it, and adds a state only to one that did not finish', () => {
    expect(decisionSentence(say.ko, decided({ decision: 'rejected', appliedWithoutReview: true, result: 'not-run' }))).toBe('내가 거절해서 바뀌지 않음');
    expect(decisionSentence(say.ko, decided({}))).toBe('허용했어요 · 변경 4건');
    expect(decisionSentence(say.ko, decided({ appliedWithoutReview: true, result: 'failed' }))).toBe('리뷰 없이 반영했어요 · 변경 4건 · 실패');
  });
});

describe('what a turn did to the folder', () => {
  it('lists broken relations and cycles, marking a partial cycle count as at least', () => {
    expect(problemSentence(say.ko, { unresolvedEdges: 2, dependencyCycles: 1 })).toBe('끊어진 관계 2개 · 순환 의존 1개');
    expect(problemSentence(say.ko, { unresolvedEdges: 0, dependencyCycles: 3, dependencyCyclesPartial: true })).toBe('순환 의존 3개 이상');
  });
});
