import type { WhenFact } from './checks-path-types';
import type { EventFilter, EventRule, JobFacts, WorkflowFacts } from './workflow-facts';

/**
 * Where GitHub's trigger rules place a workflow on the path: Pull request, or After merge under On
 * main or Release or by hand. A workflow sits in every place its triggers name.
 */

export type ReadableWorkflow = Extract<WorkflowFacts, { readable: true }>;

export interface WorkflowPlaces {
  pullRequest: WhenFact | null;
  onMain: WhenFact | null;
  release: WhenFact | null;
}

const PULL_REQUEST_EVENTS = ['pull_request', 'pull_request_target', 'merge_group'];
const BY_HAND = 'workflow_dispatch';
const BY_HAND_OR_CALL = new Set([BY_HAND, 'workflow_call']);

/** The page is not told which branch is the repository's own. */
const MAIN_BRANCHES = new Set(['main', 'master', '**']);

const isBranchFiltered = (filter: EventFilter) => filter.branches !== null;
const leavesMainOut = (filter: EventFilter) => (filter.branchesIgnore ?? []).some((branch) => MAIN_BRANCHES.has(branch));
const isTagFiltered = (filter: EventFilter) => filter.tags !== null || filter.tagsIgnore !== null;

function whenOf(workflow: ReadableWorkflow, events: readonly string[], byHandExtra: boolean): WhenFact | null {
  if (events.length === 0) return null;
  const filters = events.map((event) => workflow.triggers.get(event)!);
  const unfiltered = filters.some((filter) => filter.paths === null);
  const collect = (pick: (filter: EventFilter) => readonly string[] | null) => [...new Set(filters.flatMap((filter) => pick(filter) ?? []))];
  return {
    events,
    paths: unfiltered ? [] : collect((filter) => filter.paths),
    pathsIgnore: collect((filter) => filter.pathsIgnore),
    branches: collect((filter) => filter.branches),
    tags: collect((filter) => filter.tags),
    byHand: byHandExtra,
  };
}

/**
 * A `push` with a `branches` filter runs On main; with only tags, at a release; with neither on every
 * branch, so for a pull request's commits and On main, unless `branches-ignore` leaves main out.
 */
export function workflowPlaces(workflow: ReadableWorkflow): WorkflowPlaces {
  const { triggers } = workflow;
  const push = triggers.get('push');
  const pullRequest = PULL_REQUEST_EVENTS.filter((event) => triggers.has(event));
  const isOnEveryBranch = push !== undefined && !isBranchFiltered(push) && !isTagFiltered(push);
  if (isOnEveryBranch) pullRequest.push('push');
  const isPushedMain = push !== undefined && (isBranchFiltered(push) || (isOnEveryBranch && !leavesMainOut(push)));
  const onMain = [isPushedMain ? 'push' : null, triggers.has('schedule') ? 'schedule' : null].filter(
    (event): event is string => event !== null,
  );
  const release = [triggers.has('release') ? 'release' : null, push && isTagFiltered(push) ? 'push' : null].filter(
    (event): event is string => event !== null,
  );
  const events = [...triggers.keys()];
  const onlyByHandOrCall = events.length > 0 && events.every((event) => BY_HAND_OR_CALL.has(event));
  if (onlyByHandOrCall) release.push(...events);
  const byHand = triggers.has(BY_HAND) && !onlyByHandOrCall;
  return {
    pullRequest: whenOf(workflow, pullRequest, byHand),
    onMain: whenOf(workflow, onMain, byHand),
    release: whenOf(workflow, release, byHand),
  };
}

export function allowsEvent(rule: EventRule, event: string): boolean {
  return rule.only !== null ? rule.only.includes(event) : !rule.except.includes(event);
}

/** A job's When in one place after its event rule; null when the rule keeps it from every event there. */
export function jobWhen(job: JobFacts, when: WhenFact | null): WhenFact | null {
  if (when === null) return null;
  const events = when.events.filter((event) => allowsEvent(job.events, event));
  if (events.length === 0) return null;
  return { ...when, events, byHand: when.byHand && allowsEvent(job.events, BY_HAND) };
}
