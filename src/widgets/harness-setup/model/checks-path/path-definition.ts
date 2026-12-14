import type {
  PathMarkId,
  PathMarkShape,
  PathRow,
  PathRowKind,
  PathStageId,
  PathZone,
} from './checks-path-types';

/**
 * The one definition of the Checks path: stage order, groups, marks and detail sections. The view
 * iterates these lists and never spells them out, so a change to a stage, a mark or a detail section
 * is made here and in its copy.
 */

export interface PathGroupDefinition {
  id: string;
  /** A heading's message key; null when the group needs none. */
  headingKey: string | null;
  /** Whether its rows count toward the stage's number. */
  counted: boolean;
}

export interface PathStageDefinition {
  id: PathStageId;
  zone: PathZone;
  nameKey: string;
  whenKey: string;
  /** Message key of the count on the path (an ICU plural over `count`). */
  countKey: string;
  groups: readonly PathGroupDefinition[];
  /** The tab's tool filter narrows only this stage; the rest run whichever tool worked. */
  filtered: boolean;
}

export interface PathMarkDefinition {
  id: PathMarkId;
  shape: PathMarkShape;
  labelKey: string;
}

/** In list order. A job in `partlyLocal` runs some checks before push and some only in CI. */
export const PATH_MARKS: readonly PathMarkDefinition[] = Object.freeze([
  { id: 'ciOnly', shape: 'ring', labelKey: 'checks.path.mark.ciOnly' },
  { id: 'partlyLocal', shape: 'half', labelKey: 'checks.path.mark.partlyLocal' },
  { id: 'local', shape: 'filled', labelKey: 'checks.path.mark.local' },
  { id: 'cantTell', shape: 'dashed', labelKey: 'checks.path.mark.cantTell' },
]);

/** A workflow Atlas could not read: listed in both CI stages, counted in neither. */
export const UNREADABLE_GROUP: PathGroupDefinition = Object.freeze({ id: 'unreadable', headingKey: null, counted: false });

export const PATH_STAGES: readonly PathStageDefinition[] = Object.freeze([
  {
    id: 'edit',
    zone: 'local',
    nameKey: 'checks.path.stage.edit.name',
    whenKey: 'checks.path.stage.edit.when',
    countKey: 'checks.path.count.hooks',
    groups: [],
    filtered: true,
  },
  {
    id: 'commit',
    zone: 'local',
    nameKey: 'checks.path.stage.commit.name',
    whenKey: 'checks.path.stage.commit.when',
    countKey: 'checks.path.count.gitHooks',
    groups: [
      { id: 'commit', headingKey: null, counted: true },
      { id: 'afterPull', headingKey: 'checks.path.group.afterPull', counted: false },
    ],
    filtered: false,
  },
  {
    id: 'push',
    zone: 'local',
    nameKey: 'checks.path.stage.push.name',
    whenKey: 'checks.path.stage.push.when',
    countKey: 'checks.path.count.commands',
    groups: [
      { id: 'hook', headingKey: null, counted: false },
      { id: 'checks', headingKey: 'checks.path.group.checks', counted: true },
      { id: 'scripts', headingKey: 'checks.path.group.scripts', counted: true },
    ],
    filtered: false,
  },
  {
    id: 'pullRequest',
    zone: 'ci',
    nameKey: 'checks.path.stage.pullRequest.name',
    whenKey: 'checks.path.stage.pullRequest.when',
    countKey: 'checks.path.count.jobs',
    groups: [...PATH_MARKS.map((mark) => ({ id: mark.id, headingKey: mark.labelKey, counted: true })), UNREADABLE_GROUP],
    filtered: false,
  },
  {
    id: 'merged',
    zone: 'ci',
    nameKey: 'checks.path.stage.merged.name',
    whenKey: 'checks.path.stage.merged.when',
    countKey: 'checks.path.count.workflows',
    groups: [
      { id: 'onMain', headingKey: 'checks.path.group.onMain', counted: true },
      { id: 'release', headingKey: 'checks.path.group.release', counted: true },
      UNREADABLE_GROUP,
    ],
    filtered: false,
  },
]);

/** Git hooks by the stage and group they run in; other hook names and helper files are not drawn. */
export const GIT_HOOK_PLACES: ReadonlyMap<string, { stage: 'commit' | 'push'; group: string }> = new Map([
  ['pre-commit', { stage: 'commit', group: 'commit' }],
  ['prepare-commit-msg', { stage: 'commit', group: 'commit' }],
  ['commit-msg', { stage: 'commit', group: 'commit' }],
  ['post-checkout', { stage: 'commit', group: 'afterPull' }],
  ['post-merge', { stage: 'commit', group: 'afterPull' }],
  ['post-rewrite', { stage: 'commit', group: 'afterPull' }],
  ['pre-push', { stage: 'push', group: 'hook' }],
]);

export type DetailSectionId =
  | 'path'
  | 'hooksFolder'
  | 'commands'
  | 'declared'
  | 'cantTellWhy'
  | 'verdict'
  | 'runsOn'
  | 'when'
  | 'condition'
  | 'jobs'
  | 'unreadable';

export type DetailActionId = 'copyPath' | 'copyCommand' | 'askPush' | 'askJob';

export interface DetailDefinition {
  /** Every section the kind can show, in order; `detailFor` keeps those a row has. */
  sections: readonly DetailSectionId[];
  actions: readonly DetailActionId[];
}

export const PATH_DETAILS: Readonly<Record<PathRowKind, DetailDefinition>> = Object.freeze({
  hook: { sections: ['path', 'hooksFolder'], actions: ['copyPath', 'askPush'] },
  command: { sections: ['commands', 'declared', 'cantTellWhy'], actions: ['copyCommand'] },
  job: { sections: ['verdict', 'runsOn', 'when', 'condition', 'commands'], actions: ['copyCommand', 'askJob'] },
  workflow: { sections: ['path', 'unreadable', 'when', 'jobs'], actions: ['copyPath', 'copyCommand'] },
});

/** Ask an agent appears only where there is a question: pre-push, and jobs CI runs that push does not. */
const ASKING_MARKS: ReadonlySet<PathMarkId> = new Set(['ciOnly', 'partlyLocal', 'cantTell']);

function sectionShown(row: PathRow, section: DetailSectionId): boolean {
  switch (row.kind) {
    case 'hook':
      return true;
    case 'command':
      if (section === 'declared') return row.command.declared !== null;
      if (section === 'cantTellWhy') return row.command.declared === null && row.command.kind === 'script';
      return true;
    case 'job':
      if (section === 'condition') return row.condition !== null;
      if (section === 'runsOn') return row.runsOn.length > 0;
      if (section === 'commands') return row.commands.length > 0;
      return true;
    case 'workflow':
      if (section === 'unreadable') return !row.readable;
      if (section === 'when' || section === 'jobs') return row.readable;
      return true;
  }
}

function actionShown(row: PathRow, action: DetailActionId): boolean {
  switch (action) {
    case 'askPush':
      return row.kind === 'hook' && row.name === 'pre-push';
    case 'askJob':
      return row.kind === 'job' && ASKING_MARKS.has(row.verdict.mark);
    case 'copyCommand':
      if (row.kind === 'job') return row.commands.length > 0;
      if (row.kind === 'workflow') return row.jobs.some((job) => job.commands.length > 0);
      return true;
    case 'copyPath':
      return true;
  }
}

/** The sections and actions one row's detail shows, in `PATH_DETAILS` order. */
export function detailFor(row: PathRow): DetailDefinition {
  const definition = PATH_DETAILS[row.kind];
  return {
    sections: definition.sections.filter((section) => sectionShown(row, section)),
    actions: definition.actions.filter((action) => actionShown(row, action)),
  };
}

/** Push on arrival, as the last moment the person controls; else the first stage with something. */
export function initialStageId(stages: readonly { id: PathStageId; empty: boolean }[]): PathStageId {
  const push = stages.find((stage) => stage.id === 'push');
  if (push && !push.empty) return 'push';
  return stages.find((stage) => !stage.empty)?.id ?? 'push';
}
