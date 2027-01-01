import { useMemo } from 'react';

import type { HarnessReport } from '@/entities/agent-files';
import type { VaultDoc } from '@/entities/docs-vault';
import { hostPlatform } from '@/shared/lib/desktop-shell/shared-keyring';
import type { HarnessScopes } from '@/shared/lib/harness-scopes/tauri-harness-scopes';

import { checksAnswer, contextAnswer, guardrailsAnswer, guardsOf, type Guards, type SectionAnswer } from '../model/answers/section-answers';
import { buildChecksPath } from '../model/checks-path/build-checks-path';
import { checksPathInput } from '../model/checks-path/checks-path-input';
import { missedKinds } from '../model/checks-path/repeated-fixes-kinds';
import { type HarnessSectionTab, type HarnessSetupModel } from './use-harness-setup-model';

export interface SectionAnswers extends Record<HarnessSectionTab, SectionAnswer> {
  guards: Guards;
}

/** What Context, Guardrails and Hooks & CI each answer, whatever tool the tabs are narrowed to. */
export function useSectionAnswers({ model, report, scopes, docs }: {
  model: HarnessSetupModel;
  report: HarnessReport;
  scopes: HarnessScopes | null;
  docs: readonly VaultDoc[];
}): SectionAnswers {
  const { all, scopeGroupsAll } = model;
  const editCount = scopeGroupsAll
    ? (scopeGroupsAll.get('hooks')?.count ?? 0)
    : (all.sections.flatMap(({ groups }) => groups).find(({ id }) => id === 'hooks')?.items.length ?? 0);
  const path = useMemo(() => buildChecksPath(checksPathInput(report, { editCount, platform: hostPlatform() })), [report, editCount]);
  const missed = useMemo(() => missedKinds(docs).length, [docs]);
  const blockingHooks = scopeGroupsAll?.get('blockingHooks') ?? null;
  return useMemo(
    () => ({
      context: contextAnswer(all),
      guardrails: guardrailsAnswer(all, scopes, blockingHooks),
      checks: checksAnswer(all, path, missed),
      guards: guardsOf(all, scopes, blockingHooks),
    }),
    [all, scopes, blockingHooks, path, missed],
  );
}
