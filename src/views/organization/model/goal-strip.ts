import type { ChartGoal } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

/** One place on the goal strip: a goal alone, or two goals that pull against each other, side by side. */
export type GoalStripItem = { kind: 'goal'; goal: ChartGoal } | { kind: 'pull'; left: ChartGoal; right: ChartGoal };

const pulls = (left: ChartGoal, right: ChartGoal) =>
  left.pullsAgainst.some((goal) => goal.slug === right.slug) || right.pullsAgainst.some((goal) => goal.slug === left.slug);

/**
 * The goals the strip shows: only those that carry tension, in the command's order, which already
 * puts each next to the goals it pulls against. Two neighbours that pull against each other become
 * one pair; a goal is in at most one pair.
 */
export function goalStrip(goals: readonly ChartGoal[]): GoalStripItem[] {
  const tense = goals.filter((goal) => goal.tension);
  const items: GoalStripItem[] = [];
  for (let index = 0; index < tense.length; index += 1) {
    const goal = tense[index];
    const next = tense[index + 1];
    if (next && pulls(goal, next)) {
      items.push({ kind: 'pull', left: goal, right: next });
      index += 1;
    } else {
      items.push({ kind: 'goal', goal });
    }
  }
  return items;
}

/** The most goals the strip draws; the rest are counted on one chip that opens every goal. */
export const GOAL_STRIP_LIMIT = 8;

const goalsIn = (item: GoalStripItem) => (item.kind === 'pull' ? 2 : 1);

/**
 * The strip's places up to `GOAL_STRIP_LIMIT` goals, in order, a pulling pair never split (a pair
 * that would pass the limit is left out with all after it), and how many goals are left out.
 */
export function capGoalStrip(items: readonly GoalStripItem[], limit = GOAL_STRIP_LIMIT): { shown: GoalStripItem[]; more: number } {
  const shown: GoalStripItem[] = [];
  let goals = 0;
  for (const item of items) {
    if (goals + goalsIn(item) > limit) break;
    shown.push(item);
    goals += goalsIn(item);
  }
  const total = items.reduce((sum, item) => sum + goalsIn(item), 0);
  return { shown, more: total - goals };
}
