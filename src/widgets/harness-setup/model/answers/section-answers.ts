import type { HarnessScopes } from '@/shared/lib/harness-scopes/tauri-harness-scopes';

import type { ChecksPath } from '../checks-path/checks-path-types';
import type { HarnessSetup, SetupGroupId, SetupItem } from '../harness-setup';
import { parityPlaces, reportItemFor, type ScopeHookGroup } from '../scope-hook-groups';
import { setupFaults, type SetupFault } from './setup-faults';

/** A message under `harness.answers` and the values it takes. */
export interface AnswerWords {
  key: string;
  values?: Record<string, string | number>;
}

/** What one section tab answers about this repository: its title, and one more fact where there is one. */
export interface SectionAnswer {
  title: AnswerWords;
  /** `file` is a path, shown as written. */
  second: AnswerWords | { file: string } | null;
  fault: SetupFault | null;
}

const groupItems = (setup: HarnessSetup, id: SetupGroupId): readonly SetupItem[] =>
  setup.sections.flatMap((section) => section.groups).find((group) => group.id === id)?.items ?? [];

function faultTitle(fault: SetupFault): AnswerWords {
  return fault.kind === 'codex-cap'
    ? { key: 'fault.cap.title', values: { file: fault.path } }
    : { key: `fault.${fault.tab}.${fault.refuses ? 'refused' : 'title'}`, values: { count: fault.hooks.length } };
}

const faultOn = (setup: HarnessSetup, tab: SetupFault['tab']) => setupFaults(setup).find((fault) => fault.tab === tab) ?? null;

export function contextAnswer(setup: HarnessSetup): SectionAnswer {
  const fault = faultOn(setup, 'context');
  const rules = groupItems(setup, 'rules');
  const byPath = rules.filter((rule) => rule.loading === 'path').length;
  const paths = setup.claudeSessionPaths;
  const second = byPath > 0 ? { key: 'context.byPath', values: { count: byPath, total: rules.length } } : paths.length === 1 ? { file: paths[0]! } : null;
  const title = (): AnswerWords => {
    if (fault) return faultTitle(fault);
    if (paths.length > 0) return { key: 'context.claude', values: { count: paths.length } };
    if (setup.codexSession) return { key: 'context.codex' };
    if (setup.leavesGuidesOut) return { key: 'context.leftOut' };
    return setup.sections.find(({ id }) => id === 'context')?.total === 0 ? { key: 'context.nothing' } : { key: 'context.noneAtStart' };
  };
  return { title: title(), second, fault };
}

const STOPS_NOTHING: ReadonlySet<SetupItem['hookStatus']> = new Set(['missing', 'empty']);

/**
 * Hooks that can stop an action, one per script as Guardrails lists them: a hook whose script is
 * missing or empty, one that runs beside the action, and Claude Code's while its settings turn every hook
 * off stop nothing. O(rows × items).
 */
function stoppingHooks(setup: HarnessSetup, scopes: HarnessScopes | null, group: ScopeHookGroup | null): number {
  if (!scopes || !group) {
    const scripts = groupItems(setup, 'blockingHooks').filter((item) => !STOPS_NOTHING.has(item.hookStatus)).map((item) => item.label.split('/').pop());
    return new Set(scripts).size;
  }
  const claudeHooksOff = (scopes.skipAsking?.hooksOff.length ?? 0) > 0;
  const stops = ({ file, row }: ReturnType<typeof parityPlaces>[number]['rows'][number]['cells'][number]) =>
    row.hook.async !== true &&
    !(claudeHooksOff && file.tool === 'claude-code') &&
    !STOPS_NOTHING.has(reportItemFor(file, row.hook, scopes, setup.items)?.hookStatus);
  return parityPlaces(group.headings).reduce((sum, place) => sum + place.rows.filter((row) => row.cells.some(stops)).length, 0);
}

export interface Guards {
  deny: number;
  ask: number;
  hooks: number;
}

export function guardsOf(setup: HarnessSetup, scopes: HarnessScopes | null, blockingHooks: ScopeHookGroup | null): Guards {
  const counts = groupItems(setup, 'permissions').flatMap((item) => item.permissionCounts ?? []);
  return {
    deny: counts.reduce((sum, count) => sum + count.deny, 0),
    ask: counts.reduce((sum, count) => sum + count.ask, 0),
    hooks: stoppingHooks(setup, scopes, blockingHooks),
  };
}

export function guardrailsAnswer(setup: HarnessSetup, scopes: HarnessScopes | null, blockingHooks: ScopeHookGroup | null): SectionAnswer {
  const fault = faultOn(setup, 'guardrails');
  const { deny, ask, hooks } = guardsOf(setup, scopes, blockingHooks);
  const skip = scopes?.skipAsking ?? null;
  const title = (): AnswerWords => {
    if (fault) return faultTitle(fault);
    if (deny > 0 && hooks > 0) return { key: 'guardrails.both', values: { deny, hooks } };
    if (deny > 0) return { key: 'guardrails.rules', values: { deny } };
    if (hooks > 0) return { key: 'guardrails.hooks', values: { hooks } };
    if (ask > 0) return { key: 'guardrails.ask', values: { ask } };
    return { key: 'guardrails.nothing' };
  };
  return { title: title(), second: skip ? { key: 'guardrails.skips', values: { on: skip.on, count: skip.count } } : null, fault };
}

/** `missed` is how many kinds of problem a look found the checks let through. */
export function checksAnswer(setup: HarnessSetup, path: ChecksPath, missed: number): SectionAnswer {
  const fault = faultOn(setup, 'checks');
  const stage = (id: ChecksPath['stages'][number]['id']) => path.stages.find((entry) => entry.id === id)!;
  const { count: jobs, onlyCiCount, groups } = stage('pullRequest');
  const onlyCi = onlyCiCount ?? 0;
  const title = (): AnswerWords => {
    if (fault) return faultTitle(fault);
    if (path.stages.every((entry) => entry.empty)) return { key: 'checks.nothing' };
    if (!path.hasCi) return { key: 'checks.noCi' };
    if (jobs === 0) return { key: 'checks.noJobs' };
    if (onlyCi === jobs) return { key: 'checks.allOnlyCi', values: { jobs } };
    if (onlyCi > 0) return { key: 'checks.someOnlyCi', values: { jobs, count: onlyCi } };
    return groups.every((group) => group.mark === 'local') ? { key: 'checks.allLocal', values: { jobs } } : { key: 'checks.jobs', values: { jobs } };
  };
  const second = (): AnswerWords | null => {
    if (missed > 0) return { key: 'checks.missed', values: { count: missed } };
    return stage('commit').empty && stage('push').empty && path.hasCi ? { key: 'checks.noneLocal' } : null;
  };
  return { title: title(), second: second(), fault };
}
