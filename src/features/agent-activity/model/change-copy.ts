import type { WorkDecision } from '@/shared/contract/vault';
import type { VaultProblemCounts } from '@/shared/lib/agent-activity/agent-notifications';
import type { AgentWriteCounts } from '@/shared/lib/agent-activity/agent-work-session';
import type { AgentTurn } from './agent-changes';

type Say = (key: string, values?: Record<string, number | string>) => string;

const DID = ['added', 'edited', 'removed'] as const;

function countsOf(groups: AgentTurn['groups']): AgentWriteCounts {
  const counts: AgentWriteCounts = { concepts: { added: 0, edited: 0, removed: 0 }, relations: { added: 0, edited: 0, removed: 0 } };
  for (const { kind, count } of groups) {
    const what = kind.startsWith('relations') ? 'relations' : 'concepts';
    const did = kind.endsWith('Added') ? 'added' : kind.endsWith('Removed') ? 'removed' : 'edited';
    counts[what][did] += count;
  }
  return counts;
}

/**
 * What a turn did, in the two largest counts of what it mostly changed: the relations or the
 * concepts, never the two in one number. The opened turn lists the rest.
 */
export function turnSentence(t: Say, { groups, concepts }: Pick<AgentTurn, 'groups' | 'concepts'>): string {
  if (groups.length === 1 && groups[0]!.kind === 'conceptsEdited' && concepts.length === 1) return t('did.textEdited');
  const counts = countsOf(groups);
  const total = (what: keyof AgentWriteCounts) => DID.reduce((sum, did) => sum + counts[what][did], 0);
  const what = total('relations') > total('concepts') ? 'relations' : 'concepts';
  return DID.map((did) => ({ did, count: counts[what][did] }))
    .filter(({ count }) => count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 2)
    .map(({ did, count }, index) => t(index === 0 ? `did.${what}.${did}` : `did.also.${did}`, { count }))
    .join(t('did.join'));
}

/** Who answered matters: a write nobody pressed must never read as the person's allow. */
export function decisionSentence(t: Say, { appliedWithoutReview, decision, items, result }: WorkDecision): string {
  if (decision === 'rejected') return t('refused');
  const said = [t(appliedWithoutReview ? 'decisionWithoutReview' : 'decisionAllowed'), t('decisionItems', { count: items })];
  return (result === 'completed' ? said : [...said, t(`receiptResult.${result}`)]).join(t('summaryJoin'));
}

export function problemSentence(t: Say, { dependencyCycles, dependencyCyclesPartial, unresolvedEdges }: VaultProblemCounts): string {
  const said: string[] = [];
  if (unresolvedEdges > 0) said.push(t('problemUnresolved', { count: unresolvedEdges }));
  if (dependencyCycles > 0) said.push(t(dependencyCyclesPartial ? 'problemCyclesAtLeast' : 'problemCycles', { count: dependencyCycles }));
  return said.join(t('summaryJoin'));
}
