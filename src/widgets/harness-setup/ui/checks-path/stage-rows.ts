import type { PathGroup, PathRow, PathStage, WhenFact, WorkflowRow } from '../../model/checks-path/checks-path-types';

/** A group shows this many rows, then Show all opens the rest in place. */
export const GROUP_ROWS_SHOWN = 12;

/**
 * The groups a stage's list draws. A workflow both On main and released is drawn once, On main,
 * and its When names both; a group left with no rows is not drawn. O(rows).
 */
export function drawnGroups(stage: PathStage): PathGroup[] {
  if (stage.id !== 'merged') return [...stage.groups];
  const onMain = new Set(stage.groups.find((group) => group.id === 'onMain')?.rows.map((row) => (row as WorkflowRow).path) ?? []);
  return stage.groups
    .map((group) => (group.id === 'release' ? { ...group, rows: group.rows.filter((row) => !onMain.has((row as WorkflowRow).path)) } : group))
    .filter((group) => group.rows.length > 0);
}

/** Every When a workflow carries in its stage, one per group it sits in. */
export function workflowWhens(stage: PathStage, row: WorkflowRow): WhenFact[] {
  return stage.groups
    .flatMap((group) => group.rows)
    .filter((entry): entry is WorkflowRow => entry.kind === 'workflow' && entry.path === row.path && entry.when !== null)
    .map((entry) => entry.when!);
}

export function drawnRows(stage: PathStage): PathRow[] {
  return drawnGroups(stage).flatMap((group) => group.rows);
}
