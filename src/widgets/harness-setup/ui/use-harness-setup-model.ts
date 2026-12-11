import { useMemo } from 'react';

import { AGENT_TOOL_LABELS, hookEventStep, type AgentTool, type HarnessReport } from '@/entities/agent-files';
import { scopeFindings, type ScopeFindings } from '@/entities/agent-scopes';
import type { HarnessScopes } from '@/shared/lib/harness-scopes/tauri-harness-scopes';

import type { ProblemKinds } from '../lib/file-marks';
import {
  buildHarnessSetup,
  SECTION_GROUPS,
  type HarnessSetup,
  type SetupGroup,
  type SetupGroupId,
  type SetupProblem,
  type SetupSectionId,
  type ToolFilter,
} from '../model/harness-setup';
import { isHookGroup, scopeHookGroups, type ScopeHookGroup } from '../model/scope-hook-groups';
import { categorySize, type SetupArea, type SetupCategory } from './HarnessItemList';

/** Every category of every stage stays drawn, empty ones dashed, so the strip keeps one shape. */
const EVERY_STAGE_GROUP: ReadonlySet<SetupGroupId> = new Set(Object.values(SECTION_GROUPS).flat());

function categoryKey(section: string, group: SetupGroup['id']): string {
  return `${section}:${group}`;
}

/**
 * Every category the repository has, in reading order, with what the tool filter leaves in it: a
 * category the filter empties stays listed with 0; one that holds nothing under any filter is
 * `absent`. O(categories + items + problems).
 */
function areasOf(
  all: HarnessSetup,
  shown: HarnessSetup,
  scopeGroups: ReadonlyMap<SetupGroupId, ScopeHookGroup> | null,
  scopeGroupsAll: ReadonlyMap<SetupGroupId, ScopeHookGroup> | null,
): SetupArea[] {
  const categoryOfItem = new Map<string, string>();
  for (const section of shown.sections) {
    for (const group of [...section.groups, ...section.aside]) {
      for (const item of group.items) {
        for (const key of [item.key, ...(item.files ?? []).map((file) => file.key)]) {
          categoryOfItem.set(key, categoryKey(section.id, group.id));
        }
      }
    }
  }
  const problemsByCategory = new Map<string, number>();
  const firstProblemBySection = new Map<string, SetupProblem>();
  for (const problem of shown.problems) {
    const key = categoryOfItem.get(problem.itemKey);
    if (!key) continue;
    problemsByCategory.set(key, (problemsByCategory.get(key) ?? 0) + 1);
    const section = key.slice(0, key.indexOf(':'));
    if (!firstProblemBySection.has(section)) firstProblemBySection.set(section, problem);
  }
  return all.sections.map((section) => {
    const shownSection = shown.sections.find((candidate) => candidate.id === section.id);
    const category = (group: SetupGroup): SetupCategory => {
      const key = categoryKey(section.id, group.id);
      const visible = [...(shownSection?.groups ?? []), ...(shownSection?.aside ?? [])].find((candidate) => candidate.id === group.id);
      const count = scopeGroups && isHookGroup(group.id) ? (scopeGroups.get(group.id)?.count ?? 0) : undefined;
      const countAll = scopeGroupsAll && isHookGroup(group.id) ? (scopeGroupsAll.get(group.id)?.count ?? 0) : group.items.length;
      return {
        key,
        id: group.id,
        items: visible?.items ?? [],
        bytes: visible?.bytes ?? 0,
        problems: problemsByCategory.get(key) ?? 0,
        count,
        absent: countAll === 0,
      };
    };
    const categories = section.groups.map(category);
    const aside = section.aside.map(category);
    return {
      id: section.id,
      total: scopeGroups ? categories.reduce((sum, entry) => sum + categorySize(entry), 0) : (shownSection?.total ?? 0),
      problems: [...categories, ...aside].reduce((sum, entry) => sum + entry.problems, 0),
      firstProblem: firstProblemBySection.get(section.id) ?? null,
      categories,
      aside,
    };
  });
}

export interface HarnessSetupModel {
  /** Every item, whatever the tool filter. */
  all: HarnessSetup;
  /** What the tool filter leaves. */
  setup: HarnessSetup;
  areas: SetupArea[];
  categories: SetupCategory[];
  scopeGroups: ReadonlyMap<SetupGroupId, ScopeHookGroup> | null;
  findings: ScopeFindings | null;
  problemKinds: ProblemKinds;
  /** The agent tools found, in the labels' order: the scan's and every settings file's with hooks. */
  tools: AgentTool[];
}

/**
 * The scan regrouped under one tool filter, `null` until a report is read. Memoised per input;
 * O(items + hooks) on a change.
 */
export function useHarnessSetupModel(report: HarnessReport, scopes: HarnessScopes | null, filter: ToolFilter): HarnessSetupModel;
export function useHarnessSetupModel(report: HarnessReport | null, scopes: HarnessScopes | null, filter: ToolFilter): HarnessSetupModel | null;
export function useHarnessSetupModel(report: HarnessReport | null, scopes: HarnessScopes | null, filter: ToolFilter): HarnessSetupModel | null {
  const scopeGroupsAll = useMemo(() => (scopes ? scopeHookGroups(scopes, null) : null), [scopes]);
  const scopeGroups = useMemo(
    () => (scopes ? (filter === null ? scopeGroupsAll : scopeHookGroups(scopes, filter)) : null),
    [scopes, scopeGroupsAll, filter],
  );
  const keep = useMemo(() => new Set<SetupGroupId>([...EVERY_STAGE_GROUP, ...(scopeGroupsAll?.keys() ?? [])]), [scopeGroupsAll]);
  const findings = useMemo(
    () => (scopes ? scopeFindings(scopes, (event) => hookEventStep(event) === 'guardrails') : null),
    [scopes],
  );
  const all = useMemo(() => (report ? buildHarnessSetup(report, null, keep) : null), [report, keep]);
  const setup = useMemo(
    () => (report === null || filter === null ? all : buildHarnessSetup(report, filter, keep)),
    [all, report, filter, keep],
  );
  return useMemo(() => {
    if (!all || !setup) return null;
    const areas = areasOf(all, setup, scopeGroups, scopeGroupsAll);
    const found = new Set<AgentTool>([...all.tools, ...(scopes?.files ?? []).filter((file) => file.hooks.length > 0).map((file) => file.tool)]);
    return {
      all,
      setup,
      areas,
      categories: areas.flatMap((area) => [...area.categories, ...area.aside]),
      scopeGroups,
      findings,
      problemKinds: new Map(setup.problems.map((problem) => [problem.itemKey, problem.kind])) as ProblemKinds,
      tools: (Object.keys(AGENT_TOOL_LABELS) as AgentTool[]).filter((tool) => found.has(tool)),
    };
  }, [all, setup, scopeGroups, scopeGroupsAll, findings, scopes]);
}

/** The page's three section tabs, each one step of the agent's loop. */
export type HarnessSectionTab = 'context' | 'guardrails' | 'checks';

export const SECTION_OF_TAB: Readonly<Record<HarnessSectionTab, SetupSectionId>> = Object.freeze({
  context: 'context',
  guardrails: 'guardrails',
  checks: 'verification',
});

/** What a section tab counts under the current tool filter; its checks' aside groups are not counted. */
export function sectionCount(model: HarnessSetupModel, tab: HarnessSectionTab): number {
  return model.areas.find((area) => area.id === SECTION_OF_TAB[tab])?.total ?? 0;
}

/**
 * What a section tab holds to fix under the current tool filter: its flagged items, and on
 * Guardrails a hook outside its scope, the same lines its problems block lists.
 */
export function sectionProblemCount(model: HarnessSetupModel, tab: HarnessSectionTab): number {
  const flagged = model.areas.find((area) => area.id === SECTION_OF_TAB[tab])?.problems ?? 0;
  const outside = tab === 'guardrails' && (model.findings?.lines.some((finding) => finding.kind === 'outside') ?? false);
  return flagged + (outside ? 1 : 0);
}
