import { describe, expect, it } from 'vitest';

import type { ChartGoal } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { goalStrip } from './goal-strip';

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
