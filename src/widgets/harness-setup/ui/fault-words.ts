import type { HarnessReport } from '@/entities/agent-files';
import type { HarnessScopes } from '@/shared/lib/harness-scopes/tauri-harness-scopes';

import { configPreview } from '../lib/config-preview';
import { fixRequestOf, type FixRequest } from '../lib/fix-request';
import { eventMoments, hookSentence, joinedMatcher, type MomentWords } from '../lib/hook-sentence';
import type { MissingHook, SetupFault } from '../model/answers/setup-faults';
import type { HarnessSetup, SetupProblem } from '../model/harness-setup';
import { mergeHookRows, reportItemFor } from '../model/scope-hook-groups';
import { fixRequestText, type TranslateFn } from './harness-setup-item';

/** The request that fixes one problem, quoting the settings line that calls a missing script. */
export function problemFix(problem: SetupProblem, setup: HarnessSetup, report: HarnessReport): FixRequest | null {
  const item = setup.items.get(problem.itemKey);
  if (!item) return null;
  const config = item.namedBy ? report.contents.get(item.namedBy) : undefined;
  return fixRequestOf(item, problem, item.namedBy && config !== undefined ? configPreview(item.namedBy, config, item) : null);
}

/** What to ask an agent so that the whole fault is fixed, each missing script in its own paragraph. */
export function faultPrompt(fault: SetupFault, setup: HarnessSetup, report: HarnessReport, t: TranslateFn): string {
  const problems = fault.kind === 'codex-cap' ? [fault.problem] : fault.hooks.map(({ problem }) => problem);
  return problems
    .flatMap((problem) => {
      const request = problemFix(problem, setup, report);
      return request ? [fixRequestText(request, t)] : [];
    })
    .join('\n\n');
}

/** When a missing hook should have run; which tool it waits for is known once the settings files are read. */
export function missingHookMoment({ item }: MissingHook, setup: HarnessSetup, scopes: HarnessScopes | null, say: MomentWords): string {
  for (const file of scopes?.files ?? []) {
    const row = mergeHookRows(file.hooks).find(({ hook }) => reportItemFor(file, hook, scopes!, setup.items)?.key === item.key);
    if (!row) continue;
    const { key, values } = hookSentence(row.hook.event, joinedMatcher(row.entries.map(({ matcher }) => matcher)), row.hook.async === true);
    return say(`scopes.whenShort.${key}`, values);
  }
  return eventMoments(item.events ?? '', say);
}
