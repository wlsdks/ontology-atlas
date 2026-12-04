import { describe, expect, it } from 'vitest';

import type { ChartGoal } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { capGoalStrip, goalStrip } from './goal-strip';

const goal = (slug: string, tension: boolean, pullsAgainst: string[] = []): ChartGoal => ({
  slug, title: slug, wantedBy: [], opposedBy: [], pullsAgainst: pullsAgainst.map((other) => ({ slug: other, title: other })), differs: false, tension,
});

describe('goalStrip', () => {
  it('shows only goals with tension, in the command order, two that pull against each other as one pair', () => {
    const items = goalStrip([
      goal('faster', true, ['cheaper']),
      goal('cheaper', true),
      goal('opposed', true),
      goal('calm', false),
    ]);
    expect(items).toEqual([
      { kind: 'pull', left: expect.objectContaining({ slug: 'faster' }), right: expect.objectContaining({ slug: 'cheaper' }) },
      { kind: 'goal', goal: expect.objectContaining({ slug: 'opposed' }) },
    ]);
  });

  it('pairs a goal at most once, whichever side wrote the pull', () => {
    const items = goalStrip([goal('a', true), goal('b', true, ['a', 'c']), goal('c', true, ['b'])]);
    expect(items.map((item) => (item.kind === 'pull' ? `${item.left.slug}+${item.right.slug}` : item.goal.slug))).toEqual(['a+b', 'c']);
  });

  it('is empty when no goal carries tension', () => {
    expect(goalStrip([goal('calm', false)])).toEqual([]);
  });
});

describe('capGoalStrip', () => {
  const alone = (count: number) => goalStrip(Array.from({ length: count }, (_, index) => goal(`goal-${index}`, true)));

  it('leaves eight goals or fewer as they are', () => {
    expect(capGoalStrip(alone(8))).toEqual({ shown: alone(8), more: 0 });
  });

  it('cuts nine goals to the first eight and counts one more', () => {
    expect(capGoalStrip(alone(9))).toEqual({ shown: alone(8), more: 1 });
  });

  it('keeps a pulling pair whole, stopping at seven when the pair would start eighth', () => {
    const items = goalStrip([
      ...Array.from({ length: 7 }, (_, index) => goal(`goal-${index}`, true)),
      goal('faster', true, ['cheaper']),
      goal('cheaper', true),
    ]);
    const { shown, more } = capGoalStrip(items);
    expect(shown.map((item) => (item.kind === 'goal' ? item.goal.slug : 'pair'))).toEqual(['goal-0', 'goal-1', 'goal-2', 'goal-3', 'goal-4', 'goal-5', 'goal-6']);
    expect(more).toBe(2);
  });
});
