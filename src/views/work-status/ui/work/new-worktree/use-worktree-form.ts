import { useEffect, useState } from 'react';

import type { SavedRules } from '@/shared/contract/new-tasks';
import { useLocalVaultState } from '@/entities/vault-session';
import type { OpenTerminal } from '@/features/terminal';
import { reportPreference } from '@/shared/lib/preferences/report-preference';
import { useDebounced } from '@/shared/lib/scheduling/use-debounced';
import { tellProjectOnWork, useToldChoices } from '@/shared/lib/started-work/new-task-choices';
import { useSavedRules } from '@/shared/lib/started-work/saved-rules';
import type { PlannedStart, StartedTask } from '@/shared/lib/started-work/started-work-link';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { folderName } from '@/shared/lib/work-status/work-tracks';

import { branchOffered, type BranchChoice } from '../../../model/work/branch-choices';
import { startPressOf, type StartPress } from '../../../model/work/start-press';
import type { TaskProject, TaskProjects } from '../../../model/work/task-projects';
import { useBranchChoices, type BranchesThere } from '../../../model/work/use-branch-choices';
import { boxOf, type DeskState, type Refusal, type StartBox, type WorkDesk } from '../../../model/work/work-desk';

/** A pause in typing this long asks what a start would do. */
const PAUSE_MS = 250;
const NO_TASKS: readonly StartedTask[] = [];

export interface WorktreeFormParts {
  /** `NEW_TASK`, or the failed task it makes again. */
  boxKey: string;
  task?: StartedTask;
  /** Any folder of the repository; `null` where none is chosen. */
  repository: string | null;
  /** Those a person chooses from first, where several are open; `repository` is then not asked. */
  projects: TaskProjects | null;
  /** Why nothing can start there. */
  unusable?: string;
  /** The tasks whose agent asks the person something. */
  waiting: ReadonlySet<string>;
  /** What was pressed, while it is being made: the desk's own box is empty by then. */
  making?: StartBox | null;
  /** The changed files in a worktree, by its folder, as far as the screen around knows them. */
  uncommittedOf?: (folder: string) => number | null;
  desk: WorkDesk<OpenTerminal>;
  state: DeskState;
}

export interface WorktreeForm {
  box: StartBox;
  isMaking: boolean;
  isEmpty: boolean;
  /** An agent would get no request. Such a start waits for the button: Return is a slip there more often than a wish. */
  isWordless: boolean;
  /** Where the worktree is made; `null` until a project is chosen. */
  place: string | null;
  /** What the project is called. */
  name: string;
  project: TaskProject | null;
  projects: TaskProjects | null;
  branches: BranchesThere;
  /** The branch that stands in the tile of those that are there, chosen or not. */
  there: BranchChoice | null;
  /** The branch to go on with; `null` for a new one. */
  chosen: BranchChoice | null;
  goesOn: boolean;
  /** What is not committed in the worktree of `there`; `null` while nobody knows it. */
  uncommitted: number | null;
  would: PlannedStart | null;
  refusal: Refusal | null;
  isNameAtFault: boolean;
  hasNoCommit: boolean;
  unusable?: string;
  /** The versions of its rules; `null` where none can be read, `undefined` until that is known. */
  savedRules: SavedRules | null | undefined;
  /** A model or a version was picked, and the versions can no longer be read. */
  lostRules: boolean;
  press: StartPress;
  canPress: boolean;
  edit: (patch: Partial<StartBox>) => void;
  chooseProject: (path: string) => void;
}

/** The window's one box as the desk keeps it, with what a start of it would do. */
export function useWorktreeForm({ boxKey, task, repository, projects, unusable, waiting, making = null, uncommittedOf, desk, state }: WorktreeFormParts): WorktreeForm {
  const box = making ?? boxOf(state.boxes, boxKey, task);
  const wanted = box.project ?? projects?.meant ?? null;
  const project = projects?.open.find(({ path }) => path === wanted) ?? null;
  const place = projects ? (project?.path ?? null) : repository;
  const cannot = projects ? undefined : unusable;

  const { handle } = useLocalVaultState('handle');
  const openFolder = (handle && getTauriVaultRootPath(handle)) ?? null;
  const readable = cannot === undefined ? place : null;
  const branches = useBranchChoices(readable, state.tasks ?? NO_TASKS, waiting);
  const isRead = readable === null || branches.choices !== null;
  // Empty until it is known, so that no other name stands there first.
  const name = project?.name ?? branches.repositoryName ?? (isRead && place !== null ? folderName(place) : '');
  // Settings begins with the project a person was starting a task in.
  useEffect(() => {
    if (place !== null && cannot === undefined && name !== '') tellProjectOnWork({ path: place, name, openFolder });
  }, [place, name, openFolder, cannot]);
  const { goesOnWith, opensTerminalOnly, text, branch, startsFrom } = box;
  // The tile keeps the branch chosen last while a new one is made.
  const [lastChosen, setLastChosen] = useState(goesOnWith);
  if (goesOnWith !== null && goesOnWith !== lastChosen) setLastChosen(goesOnWith);
  const find = (reference: string | null) => branches.choices?.find((choice) => choice.reference === reference) ?? null;
  const there = find(goesOnWith ?? lastChosen) ?? branchOffered(branches.choices ?? []);
  const chosen = goesOnWith === null ? null : find(goesOnWith);

  const isMaking = making !== null || box.isStarting;
  // A branch chosen before may be gone by now, or be here as well since: a start would go on with what no tile shows.
  // An empty list is one that could not be read, which says nothing of it.
  const isGone = goesOnWith !== null && (branches.choices ?? []).length > 0 && chosen === null && !isMaking;
  const namesake = isGone ? find(goesOnWith.replace(/^refs\/remotes\/[^/]+\//, 'refs/heads/')) : null;
  useEffect(() => {
    if (isGone) desk.editBox(boxKey, { goesOnWith: namesake?.reference ?? null, preview: null });
  }, [isGone, namesake?.reference, desk, boxKey]);
  const savedRules = useSavedRules(readable, box.refusal);
  const picked = box.rules?.kind === 'version' ? box.rules.number : null;
  const isPicked = box.model !== null || box.rules !== null;
  // A start would go on with a model or a version that the window no longer offers.
  const hasNone = savedRules?.versions.length === 0;
  const cannotOffer = !isMaking && (hasNone ? isPicked : !!savedRules && picked !== null && savedRules.versions.every(({ number }) => number !== picked));
  useEffect(() => {
    if (cannotOffer) desk.editBox(boxKey, hasNone ? { model: null, rules: null } : { rules: null });
  }, [cannotOffer, hasNone, desk, boxKey]);
  const asksReport = reportPreference.use();
  // Settings opens over this form: what is kept there changes what a start makes of the same words.
  const keptForIt = useToldChoices(readable);
  const asked = useDebounced(JSON.stringify([text, branch, startsFrom, goesOnWith, opensTerminalOnly, readable, asksReport, keptForIt]), PAUSE_MS);
  useEffect(() => {
    if (readable !== null && !isMaking) void desk.previewBox(boxKey, readable);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a pause in typing asks, not the start that empties the box
  }, [asked]);

  const { preview } = box;
  const would = cannot === undefined && place !== null && preview?.is === 'would' ? preview : null;
  const told = chosen !== null && would?.makes === 'nothing' ? would.uncommitted : null;
  const uncommitted = told ?? (there?.stand.is === 'worktree' ? (uncommittedOf?.(there.stand.folder) ?? null) : null);
  // Nobody starts among changes they were not told of.
  const isCounting = chosen?.stand.is === 'worktree' && would === null && uncommitted === null;
  const press = startPressOf(chosen, opensTerminalOnly);
  // A start is refused where somebody works already, and that is where the button leads.
  const leadsThere = press.does === 'openTask' || press.does === 'showOutside';
  const standing = (preview?.is === 'refused' ? preview.why : null) ?? would?.problem ?? null;
  const refusal = leadsThere ? null : (box.refusal ?? standing);
  return {
    box,
    isMaking,
    isEmpty: text.trim() === '',
    isWordless: text.trim() === '' && !opensTerminalOnly,
    place,
    name,
    project,
    projects,
    branches,
    there,
    chosen,
    goesOn: goesOnWith !== null,
    uncommitted,
    would,
    refusal,
    isNameAtFault: goesOnWith === null && (refusal?.is === 'nameTaken' || refusal?.is === 'nameInvalid'),
    hasNoCommit: refusal?.is === 'noCommit',
    unusable: cannot,
    savedRules,
    lostRules: savedRules === null && isPicked,
    press,
    canPress: cannot === undefined && place !== null && !cannotOffer && (savedRules !== undefined || !isPicked) && (leadsThere || (standing === null && !isCounting && !isGone && chosen?.stand.is !== 'missing')),
    edit: (patch) => desk.editBox(boxKey, { ...patch, refusal: null }),
    chooseProject: (path) => {
      setLastChosen(null);
      desk.editBox(boxKey, { project: path, branch: null, startsFrom: null, goesOnWith: null, model: null, rules: null, preview: null, newBranch: null, refusal: null });
    },
  };
}
