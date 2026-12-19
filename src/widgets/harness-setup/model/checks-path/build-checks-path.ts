import { checkNames, declaredChecks, programsSummary, readCheckPrograms } from './check-programs-file';
import type {
  ChecksPath,
  ChecksPathInput,
  CommandFact,
  CommandRow,
  GitHookRow,
  JobRow,
  PathMarkId,
  PathRow,
  PathStage,
  PathStageId,
  WhenFact,
  WorkflowRow,
} from './checks-path-types';
import { groupByMark, jobVerdict, localChecks } from './job-groups';
import { GIT_HOOK_PLACES, initialStageId, PATH_MARKS, PATH_STAGES } from './path-definition';
import { classifyCommand, shellCommands, usesCommand, type CommandContext } from './shell-commands';
import { jobWhen, workflowPlaces, type ReadableWorkflow } from './stage-placement';
import { workflowFacts, type WorkflowFacts } from './workflow-facts';
import { compareText } from '@/shared/lib/locale-text/text-order';

/**
 * The Checks path from the files the scan read: Git hooks, workflows, check scripts, agent hook
 * commands and the optional programs file. Pure; reads nothing and runs nothing.
 * O(total text length + jobs × local checks).
 */

const DEFAULT_HOOKS_FOLDER = '.githooks';
const MARK_IDS: ReadonlySet<string> = new Set(PATH_MARKS.map((mark) => mark.id));

function folderOf(path: string): string {
  const slash = path.lastIndexOf('/');
  return slash === -1 ? '.' : path.slice(0, slash);
}

/** The same command written twice in one file is one row. */
function distinctCommands(commands: readonly CommandFact[]): CommandFact[] {
  return [...new Map(commands.map((command) => [command.written, command])).values()];
}

interface PlacedHook {
  row: GitHookRow;
  stage: 'commit' | 'push';
  group: string;
}

function gitHooks(input: ChecksPathInput, commandsOf: (text: string) => CommandFact[]): PlacedHook[] {
  const order = [...GIT_HOOK_PLACES.keys()];
  const placed: PlacedHook[] = [];
  for (const [key, text] of input.gitHookTexts) {
    const path = key.includes('/') ? key : `${DEFAULT_HOOKS_FOLDER}/${key}`;
    const name = path.slice(path.lastIndexOf('/') + 1);
    const place = GIT_HOOK_PLACES.get(name);
    if (!place) continue;
    placed.push({
      row: { kind: 'hook', id: `hook:${path}`, name, path, folder: folderOf(path), commands: distinctCommands(commandsOf(text)) },
      ...place,
    });
  }
  return placed.sort((left, right) => order.indexOf(left.row.name) - order.indexOf(right.row.name));
}

function commandRows(hook: GitHookRow): CommandRow[] {
  return hook.commands.map((command, index) => ({
    kind: 'command',
    id: `command:${hook.path}:${index}`,
    hook: hook.name,
    hookPath: hook.path,
    command,
  }));
}

function workflowRow(workflow: WorkflowFacts, group: string, when: WhenFact | null): WorkflowRow {
  return {
    kind: 'workflow',
    id: `workflow:${group}:${workflow.path}`,
    path: workflow.path,
    file: workflow.file,
    name: workflow.readable ? workflow.name : workflow.file,
    readable: workflow.readable,
    when,
    jobs: workflow.readable ? workflow.jobs.map(({ id, name, commands }) => ({ id, name, commands })) : [],
  };
}

function stageOf(id: PathStageId, rowsByGroup: ReadonlyMap<string, readonly PathRow[]>, count: number, onlyCiCount: number | null): PathStage {
  const definition = PATH_STAGES.find((stage) => stage.id === id)!;
  const groups = definition.groups
    .map((group) => ({ id: group.id, mark: MARK_IDS.has(group.id) ? (group.id as PathMarkId) : null, rows: rowsByGroup.get(group.id) ?? [] }))
    .filter((group) => group.rows.length > 0);
  const empty = id === 'edit' ? count === 0 : groups.length === 0;
  return { id, zone: definition.zone, count, onlyCiCount, groups, empty };
}

export function buildChecksPath(input: ChecksPathInput): ChecksPath {
  const programs = readCheckPrograms(input.checkProgramsFile);
  const names = checkNames(programs);
  const context: CommandContext = {
    checkScripts: new Set(input.checkScriptCommands.keys()),
    declare: (words) => declaredChecks(programs, words),
  };
  const commandsOf = (text: string) => shellCommands(text).map((command) => classifyCommand(command, context));

  const hooks = gitHooks(input, commandsOf);
  const runsBeforeCi = (hook: PlacedHook) => hook.stage === 'push' || hook.group === 'commit';
  const local = localChecks(
    [
      ...input.agentHookCommands.map(({ hook, command }) => ({ where: hook, commands: commandsOf(command) })),
      ...hooks.filter(runsBeforeCi).map(({ row }) => ({ where: row.name, commands: row.commands })),
    ],
    names,
  );

  const commitRows = new Map<string, PathRow[]>();
  for (const hook of hooks.filter((entry) => entry.stage === 'commit')) {
    commitRows.set(hook.group, [...(commitRows.get(hook.group) ?? []), hook.row]);
  }
  const prePush = hooks.find((entry) => entry.stage === 'push')?.row;
  const pushCommands = prePush ? commandRows(prePush) : [];
  const pushRows = new Map<string, PathRow[]>([
    ['hook', prePush ? [prePush] : []],
    ['checks', pushCommands.filter((row) => row.command.kind === 'check')],
    ['scripts', pushCommands.filter((row) => runsUnreadCheck(row.command))],
  ]);

  const workflows = [...input.workflowTexts]
    .sort(([left], [right]) => compareText(left, right))
    .map(([path, text]) => workflowFacts(path, text, { commands: commandsOf, uses: usesCommand }));
  const readable = workflows.filter((workflow): workflow is ReadableWorkflow => workflow.readable);
  const unreadable = workflows.filter((workflow) => !workflow.readable).map((workflow) => workflowRow(workflow, 'unreadable', null));

  const jobRows: JobRow[] = [];
  const mergedRows = new Map<string, PathRow[]>([['onMain', []], ['release', []], ['unreadable', unreadable]]);
  const mergedPaths = new Set<string>();
  for (const workflow of readable) {
    const places = workflowPlaces(workflow);
    for (const job of workflow.jobs) {
      const when = jobWhen(job, places.pullRequest);
      const verdict = when ? jobVerdict(job, local, input.host, names) : null;
      if (!when || !verdict) continue;
      jobRows.push({
        kind: 'job',
        id: `job:${workflow.path}#${job.id}`,
        jobId: job.id,
        name: job.name,
        workflowPath: workflow.path,
        workflowFile: workflow.file,
        workflowName: workflow.name,
        runsOn: job.runsOn,
        when,
        condition: job.condition,
        commands: job.commands,
        verdict,
      });
    }
    for (const group of ['onMain', 'release'] as const) {
      if (places[group] === null) continue;
      mergedRows.get(group)!.push(workflowRow(workflow, group, places[group]));
      mergedPaths.add(workflow.path);
    }
  }
  const pullRequestRows = new Map<string, PathRow[]>(groupByMark(jobRows).map((group) => [group.mark, group.rows]));
  pullRequestRows.set('unreadable', unreadable);

  const stages = [
    stageOf('edit', new Map(), input.editCount, null),
    stageOf('commit', commitRows, commitRows.get('commit')?.length ?? 0, null),
    stageOf('push', pushRows, (pushRows.get('checks')?.length ?? 0) + (pushRows.get('scripts')?.length ?? 0), null),
    stageOf('pullRequest', pullRequestRows, jobRows.length, pullRequestRows.get('ciOnly')?.length ?? 0),
    stageOf('merged', mergedRows, mergedPaths.size, null),
  ];
  return {
    stages,
    initialStage: initialStageId(stages),
    hasCi: input.workflowTexts.size > 0,
    programs: programsSummary(programs),
    checkNames: names,
  };
}

/** A script the program file declares with `checks: []` (a planner, a build, a recorder) checks nothing. */
function runsNoCheck(declared: readonly string[] | null): boolean {
  return declared !== null && declared.length === 0;
}

/** A script, or a program outside the tool table that is no build: what matching reads as unread. */
function runsUnreadCheck(command: CommandFact): boolean {
  if (runsNoCheck(command.declared)) return false;
  return command.kind === 'script' || (command.kind === 'other' && (command.declared !== null || !command.builds));
}
