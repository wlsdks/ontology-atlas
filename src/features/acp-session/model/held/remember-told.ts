import { agentUsage } from '@/entities/agent-usage';
import type { ConversationItem, ConversationShown } from '@/shared/contract/conversations';

import { rememberModel, rememberOfferedModels, rememberSeenMode } from '../session-choices/remembered-choices';
import { keepEndedEarly } from '../turns/ended-early';
import { usageReport } from './shown-state';

interface OfProgram {
  runtimeId: string;
  runtimeLabel: string | null;
  vaultRoot: string | null;
}

/** Keeps for the next start, and for other screens, what a whole conversation tells. All of it may be told again. */
export function rememberTold({ view, remembered, keptModel }: ConversationShown, of: OfProgram): void {
  if (view.session !== null) rememberUsage(view.session, view.usage, of);
  if (view.offers.models.length > 0) rememberOfferedModels(of.runtimeId, view.offers.models);
  if (keptModel !== null) rememberModel(of.vaultRoot, of.runtimeId, keptModel);
  for (const one of remembered) rememberOne(one);
}

/** The same of one thing the app tells. */
export function rememberItem(item: ConversationItem, session: string | null, of: OfProgram): void {
  if (item.kind === 'remembered') rememberOne(item.remembered);
  else if (item.kind === 'model-kept') rememberModel(of.vaultRoot, of.runtimeId, item.model);
  else if (item.kind !== 'changed') return;
  else if (item.change.kind === 'offers') rememberOfferedModels(of.runtimeId, item.change.offers.models);
  else if (item.change.kind === 'usage' && session !== null) rememberUsage(session, item.change.usage, of);
}

function rememberUsage(session: string, usage: ConversationShown['view']['usage'], { runtimeId, runtimeLabel }: OfProgram) {
  agentUsage.record({ runtimeId, name: runtimeLabel }, usageReport(session, usage));
}

function rememberOne(one: ConversationShown['remembered'][number]) {
  if (one.kind === 'seen-mode') return rememberSeenMode(one.session, one.mode);
  const how = one.how === 'on-refusal' ? 'refused' : one.how === 'failed' ? 'failed' : 'stopped';
  keepEndedEarly(one.session, { text: one.text, repeat: one.repeat, how, hasBegun: one.hasBegun });
}
