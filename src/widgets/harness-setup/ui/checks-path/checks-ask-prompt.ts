import type { ChecksPath, JobRow } from '../../model/checks-path/checks-path-types';
import { distinctLabels } from './path-words';
import { visibleLine } from './visible-text';

type Say = (key: string, values?: Record<string, string | number>) => string;

/** Marks whose jobs run something push does not: the ones Ask an agent hands on. */
const ASKED_MARKS: ReadonlySet<string> = new Set(['ciOnly', 'partlyLocal', 'cantTell']);

/** What a job runs that nothing before push runs: its CI-only checks, then the scripts Atlas does not read. */
function missedByPush(job: JobRow): string[] {
  return distinctLabels([...job.verdict.ciOnlyChecks.map((check) => check.label), ...job.verdict.unreadScripts]);
}

/** Repository text enters a draft through `visibleLine`: one line each, nothing a reader cannot see. */
function jobLine(job: JobRow): string {
  const where = [job.workflowFile, ...job.verdict.otherSystems].map(visibleLine).join(', ');
  const missed = missedByPush(job).map(visibleLine);
  return `- ${visibleLine(job.name)} (${where})${missed.length > 0 ? `: ${missed.join(', ')}` : ''}`;
}

/**
 * Pre-push's question to an agent: which of the pull-request jobs that run something push does not
 * could a check on this computer catch first. Null when no job is left to ask about. O(jobs).
 */
export function askPushPrompt(path: ChecksPath, say: Say): string | null {
  const hook = path.stages.find((stage) => stage.id === 'push')?.groups.find((group) => group.id === 'hook')?.rows[0];
  const jobs = (path.stages.find((stage) => stage.id === 'pullRequest')?.groups ?? [])
    .filter((group) => group.mark !== null && ASKED_MARKS.has(group.mark))
    .flatMap((group) => group.rows as JobRow[]);
  if (jobs.length === 0) return null;
  return say('checks.path.askPushPrompt', {
    hook: hook?.kind === 'hook' ? visibleLine(hook.path) : 'pre-push',
    jobs: jobs.map(jobLine).join('\n'),
  });
}

/** One job's question: could a check before push catch what it catches. O(commands). */
export function askJobPrompt(job: JobRow, say: Say): string {
  return say('checks.path.askJobPrompt', {
    job: visibleLine(job.name),
    workflow: visibleLine(job.workflowPath),
    checks: missedByPush(job)
      .map((label) => `- ${visibleLine(label)}`)
      .join('\n'),
    commands: job.commands.map((command) => `$ ${visibleLine(command.written)}`).join('\n'),
  });
}

/** Stands for a tab in the drafted format, where a real tab would not show. */
const TAB_WORD = '<TAB>';

/** The draft that asks an agent to make the repository's pre-push write format 1. O(1). */
export function askRecordPrompt(hookPath: string | null, say: Say): string {
  return say('checks.push.askRecordPrompt', { hook: visibleLine(hookPath ?? 'pre-push'), tab: TAB_WORD });
}
