import type { AlsoInCi } from '../../model/checks-path/also-in-ci';
import type { CommandRow, GitHookRow, JobRow, PathRow, PathStage, WhenFact, WorkflowRow } from '../../model/checks-path/checks-path-types';

/** A message and its values; the view says it. */
interface Line {
  key: string;
  values?: Record<string, string | number>;
}

export interface StageSectionRows {
  id: string;
  /** Which of the stage's two columns it stands in; one left empty gives the other the full width. */
  side: 'left' | 'right';
  title: Line;
  fact: Line | null;
  rows: readonly PathRow[];
}

const COMMAND_ORDER = { local: 0, ci: 1, cantTell: 2, none: 3 } as const;

/** What only this computer checks first, then what CI repeats, then what Atlas cannot tell; each in the hook's own order. */
export function commandsInOrder(rows: readonly CommandRow[], ciMarks: ReadonlyMap<string, AlsoInCi>): CommandRow[] {
  const place = (row: CommandRow) => COMMAND_ORDER[ciMarks.get(row.id)?.state ?? 'none'];
  return [...rows].sort((left, right) => place(left) - place(right));
}

/** What the jobs that also run before a push have in common; mixed ones are told apart by their own facts. */
function beforePushFact(jobs: readonly JobRow[]): Line | null {
  const partly = jobs.filter((job) => job.verdict.mark === 'partlyLocal').length;
  if (partly === jobs.length) return { key: 'checks.path.section.beforePushPartly' };
  return partly === 0 ? { key: 'checks.path.section.beforePushAll' } : null;
}

/**
 * A stage's sections in reading order, none without rows. Edit's come from the settings files' hooks,
 * not from here. A workflow both on main and released stands once, on main. O(rows).
 */
export function stageSections(stage: PathStage, ciMarks: ReadonlyMap<string, AlsoInCi>): StageSectionRows[] {
  const rowsOf = (...ids: string[]) => stage.groups.filter((group) => ids.includes(group.id)).flatMap((group) => group.rows);
  const section = (id: string, side: StageSectionRows['side'], rows: readonly PathRow[], fact: Line | null = null): StageSectionRows => ({
    id, side, rows, fact, title: { key: `checks.path.section.${id}`, values: { count: rows.length } },
  });
  const sections = (): StageSectionRows[] => {
    switch (stage.id) {
      case 'edit':
        return [];
      case 'commit': {
        const atCommit = rowsOf('commit').length;
        const rows = rowsOf('commit', 'afterPull');
        return [section('gitHooks', 'left', rows, atCommit > 0 && atCommit < rows.length ? { key: 'checks.path.section.gitHooksSplit', values: { count: atCommit } } : null)];
      }
      case 'push': {
        const rows = commandsInOrder(rowsOf('checks', 'scripts') as CommandRow[], ciMarks);
        const local = rows.filter((row) => ciMarks.get(row.id)?.state === 'local').length;
        return [section('commands', 'right', rows, local > 0 ? { key: 'checks.path.section.onlyHere', values: { count: local } } : null)];
      }
      case 'pullRequest': {
        const beforePush = rowsOf('partlyLocal', 'local') as JobRow[];
        return [
          section('ciOnly', 'left', rowsOf('ciOnly'), { key: 'checks.path.section.ciOnlyWhy' }),
          section('cantTell', 'left', rowsOf('cantTell'), { key: 'checks.path.section.cantTellWhy' }),
          section('unreadable', 'left', rowsOf('unreadable')),
          section('beforePush', 'right', beforePush, beforePushFact(beforePush)),
        ];
      }
      case 'merged': {
        const onMain = rowsOf('onMain') as WorkflowRow[];
        const paths = new Set(onMain.map((row) => row.path));
        return [
          section('onMain', 'left', onMain),
          section('unreadable', 'left', rowsOf('unreadable')),
          section('release', 'right', rowsOf('release').filter((row) => !paths.has((row as WorkflowRow).path))),
        ];
      }
    }
  };
  return sections().filter(({ rows }) => rows.length > 0);
}

/** The hook file a push runs, which the stage's head names. */
export function pushHookOf(stage: PathStage): GitHookRow | null {
  const row = stage.id === 'push' ? stage.groups.find((group) => group.id === 'hook')?.rows[0] : undefined;
  return row?.kind === 'hook' ? row : null;
}

/** Every When a workflow carries in its stage, one per group it sits in. */
export function workflowWhens(stage: PathStage, row: WorkflowRow): WhenFact[] {
  return stage.groups
    .flatMap((group) => group.rows)
    .filter((entry): entry is WorkflowRow => entry.kind === 'workflow' && entry.path === row.path && entry.when !== null)
    .map((entry) => entry.when!);
}
