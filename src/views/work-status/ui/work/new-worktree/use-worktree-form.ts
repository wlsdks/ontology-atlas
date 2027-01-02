import { useEffect, useMemo } from 'react';

import type { SavedRules } from '@/shared/contract/new-tasks';
import { useLocalVaultState } from '@/entities/vault-session';
import type { OpenTerminal } from '@/features/terminal';
import { reportPreference } from '@/shared/lib/preferences/report-preference';
import { useDebounced } from '@/shared/lib/scheduling/use-debounced';
import { tellProjectOnWork, useToldChoices } from '@/shared/lib/started-work/new-task-choices';
import { useSavedRules } from '@/shared/lib/started-work/saved-rules';
import type { PlannedStart, StartedTask } from '@/shared/lib/started-work/started-work-link';
import { type AgentCommand, agentOf, isNobodyPicked, USUAL_AGENT } from '@/shared/lib/started-work/task-agents';
import { AGENT_PROGRAMS } from '@/shared/contract/agent-programs';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { folderName } from '@/shared/lib/work-status/work-tracks';

import type { BranchChoice } from '../../../model/work/branch-choices';
import { startPressOf, type StartPress } from '../../../model/work/start-press';
import type { TaskProject, TaskProjects } from '../../../model/work/task-projects';
import { useBranchChoices, type BranchesThere } from '../../../model/work/use-branch-choices';
import { useTaskAgents, type TaskAgents } from './agent/use-task-agents';
import { isInTheTerminal, useAgentRuntimes } from '../use-agent-runtimes';
import { useStartAccounts, type StartAccounts } from './use-start-accounts';
import { boxOf, meantFor, type Refusal, type StartBox } from '../../../model/work/start-boxes';
import type { DeskState, WorkDesk } from '../../../model/work/work-desk';

/** A pause in typing this long asks what a start would do. */
const PAUSE_MS = 250;
const NO_TASKS: readonly StartedTask[] = [];
const NO_AGENTS: readonly AgentCommand[] = [];

export interface WorktreeFormParts {
  /** `NEW_TASK`, or the failed task it makes again. */
  boxKey: string;
  task?: StartedTask;
  /** Any folder of the repository; `null` where none is chosen. */
  repository: string | null;
  /** Where the screen names it already. */
  repositoryName?: string;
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
  /** The branch to go on with; `null` for a new one. */
  chosen: BranchChoice | null;
  goesOn: boolean;
  /** What a new branch is called: as the person wrote it, else as Atlas would name it. */
  newName: string;
  /** What is not committed in the worktree of `chosen`; `null` while nobody knows it. */
  uncommitted: number | null;
  would: PlannedStart | null;
  refusal: Refusal | null;
  /** `refusal` answered a press on Start, and was not told beforehand. */
  didNotStart: boolean;
  isNameAtFault: boolean;
  hasNoCommit: boolean;
  /** The agents beside Claude Code that Atlas has a recording of and the terminal finds, in the order they are shown. */
  otherAgents: readonly AgentCommand[];
  /** The chosen agent is not on this computer, and what the press starts would need it. */
  lacksAgent: boolean;
  startAccounts: StartAccounts;
  taskAgents: TaskAgents;
  /** The account it would open on is not on the list, and Rust refuses such a start. */
  lacksAccount: boolean;
  unusable?: string;
  /** The versions of its rules; `null` where none can be read, `undefined` until that is known. */
  savedRules: SavedRules | null | undefined;
  /** A model or a version was picked, and the versions can no longer be read. */
  lostRules: boolean;
  press: StartPress;
  canPress: boolean;
  edit: (patch: Partial<StartBox>) => void;
  /** Asks anew what a start would do here, after something was done to the folder. */
  askAgain: () => void;
  chooseProject: (path: string) => void;
}

function useOtherAgents(): readonly AgentCommand[] {
  const runtimes = useAgentRuntimes();
  return useMemo(() => (runtimes === null ? NO_AGENTS : AGENT_PROGRAMS.flatMap(({ id, command }) => (command !== USUAL_AGENT.command && runtimes.some((one) => one.id === id && isInTheTerminal(one)) ? [command] : []))), [runtimes]);
}

/** The window's one box as the desk keeps it, with what a start of it would do. */
export function useWorktreeForm({ boxKey, task, repository, repositoryName, projects, unusable, waiting, making = null, uncommittedOf, desk, state }: WorktreeFormParts): WorktreeForm {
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
  const name = project?.name ?? repositoryName ?? branches.repositoryName ?? (isRead && place !== null ? folderName(place) : '');
  // Settings begins with the project a person was starting a task in.
  useEffect(() => {
    if (place !== null && cannot === undefined && name !== '') tellProjectOnWork({ path: place, name, openFolder });
  }, [place, name, openFolder, cannot]);
  const { goesOnWith, opensTerminalOnly, text, branch, startsFrom, account, agent } = box;
  const find = (reference: string | null) => branches.choices?.find((choice) => choice.reference === reference) ?? null;
  const chosen = goesOnWith === null ? null : find(goesOnWith);

  const isMaking = making !== null || box.isStarting;
  // A branch chosen before may be gone by now, or be here as well since: a start would go on with what the form does not show.
  // An empty list is one that could not be read, which says nothing of it.
  const isGone = goesOnWith !== null && (branches.choices ?? []).length > 0 && chosen === null && !isMaking;
  const namesake = isGone ? find(goesOnWith.replace(/^refs\/remotes\/[^/]+\//, 'refs/heads/')) : null;
  useEffect(() => {
    if (isGone) desk.editBox(boxKey, { goesOnWith: namesake?.reference ?? null, preview: null });
  }, [isGone, namesake?.reference, desk, boxKey]);
  const savedRules = useSavedRules(readable, box.refusal);
  const picked = box.rules?.kind === 'version' ? box.rules.number : null;
  const picksAccount = agentOf(agent)?.taskPicksAccount === true;
  const isPicked = picksAccount && (box.model !== null || box.rules !== null);
  // A start would go on with a model or a version that the window no longer offers.
  const hasNone = savedRules?.versions.length === 0;
  const cannotOffer = !isMaking && picksAccount && (hasNone ? isPicked : !!savedRules && picked !== null && savedRules.versions.every(({ number }) => number !== picked));
  useEffect(() => {
    if (cannotOffer) desk.editBox(boxKey, hasNone ? { model: null, rules: null } : { rules: null });
  }, [cannotOffer, hasNone, desk, boxKey]);
  const asksReport = reportPreference.use();
  // Settings opens over this form: what is kept there changes what a start makes of the same words.
  const keptForIt = useToldChoices(readable);
  const asked = useDebounced(JSON.stringify([text, branch, startsFrom, goesOnWith, opensTerminalOnly, agent, account, box.place, readable, asksReport, keptForIt]), PAUSE_MS);
  useEffect(() => {
    if (readable !== null && !isMaking) void desk.previewBox(boxKey, readable);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a pause in typing asks, not the start that empties the box
  }, [asked]);

  const { preview } = box;
  const would = cannot === undefined && place !== null && preview?.is === 'would' ? preview : null;
  const told = chosen !== null && would?.makes === 'nothing' ? would.uncommitted : null;
  const uncommitted = told ?? (chosen?.stand.is === 'worktree' ? (uncommittedOf?.(chosen.stand.folder) ?? null) : null);
  // Nobody starts among changes they were not told of.
  const isCounting = chosen?.stand.is === 'worktree' && would === null && uncommitted === null;
  const press = startPressOf(chosen, opensTerminalOnly);
  // A start is refused where somebody works already, and that is where the button leads.
  const leadsThere = press.does === 'openTask' || press.does === 'showOutside';
  const standing = (preview?.is === 'refused' ? preview.why : null) ?? would?.problem ?? null;
  const refusal = leadsThere ? null : (box.refusal ?? standing);
  const startAccounts = useStartAccounts(place);
  const { accounts, opensOn } = startAccounts;
  const taskAgents = useTaskAgents();
  const lacksAgent = !opensTerminalOnly && !leadsThere && would?.agentMissing === true;
  const otherAgents = useOtherAgents();
  // Nobody who has one agent alone is asked to pick it. A picked one is never changed: its words would go to another provider.
  const standsIn = !isMaking && task === undefined && lacksAgent && agent === USUAL_AGENT.command && isNobodyPicked() ? (otherAgents[0] ?? null) : null;
  useEffect(() => {
    if (standsIn !== null) desk.editBox(boxKey, { agent: standsIn, preview: null });
  }, [standsIn, desk, boxKey]);
  const lacksAccount = picksAccount && !opensTerminalOnly && !leadsThere && !lacksAgent && accounts.length > 0 && accounts.every(({ id }) => id !== (account ?? opensOn));
  const isWordless = text.trim() === '' && !opensTerminalOnly;
  // An agent without a sentence, on a branch nobody named, has nothing to begin with.
  const hasNothingToStart = isWordless && press.does === 'create' && goesOnWith === null && branch === null;
  return {
    box,
    isMaking,
    isEmpty: text.trim() === '',
    isWordless,
    place,
    name,
    project,
    projects,
    branches,
    chosen,
    goesOn: goesOnWith !== null,
    newName: branch ?? box.newBranch?.branch ?? '',
    uncommitted,
    would,
    refusal,
    didNotStart: refusal !== null && box.refusal !== null,
    isNameAtFault: goesOnWith === null && (refusal?.is === 'nameTaken' || refusal?.is === 'nameInvalid'),
    hasNoCommit: refusal?.is === 'noCommit',
    otherAgents,
    lacksAgent,
    startAccounts,
    taskAgents,
    lacksAccount,
    unusable: cannot,
    savedRules,
    lostRules: savedRules === null && isPicked,
    press,
    canPress: cannot === undefined && place !== null && !hasNothingToStart && !lacksAccount && !cannotOffer && (savedRules !== undefined || !isPicked) && (leadsThere || (standing === null && !isCounting && !isGone && chosen?.stand.is !== 'missing')),
    edit: (patch) => desk.editBox(boxKey, { ...patch, refusal: null }),
    askAgain: () => {
      if (readable === null || isMaking) return;
      // What stands there goes only with the answer, so that no line blinks at a mere look.
      void desk.previewBox(boxKey, readable).then(() => desk.editBox(boxKey, { refusal: null }));
    },
    chooseProject: (path) => desk.editBox(boxKey, meantFor(path)),
  };
}
