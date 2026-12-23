import { useMemo } from 'react';
import { useTranslations } from 'use-intl';

import { useAgentMarks, type AgentTagWords } from '@/widgets/ontology-map';

/** What the tags beside the agents' rings say. */
export function useAgentTagWords(): AgentTagWords {
  const t = useTranslations('topology.agentWork');
  const tStatus = useTranslations('acpChat.status');
  return useMemo(() => ({
    verb: (verb, count) => (verb === 'reading' && count > 1 ? t('readingCount', { count }) : t(verb)),
    waiting: tStatus('awaiting'),
    notShown: t('notShown'),
    show: (name) => t('show', { name }),
  }), [t, tStatus]);
}

type AgentKey = { shape: 'agentNow' | 'agentRead' | 'agentChanged'; label: string };

/** The legend's lines for the agents' marks, each only while its mark stands on the map. */
export function useAgentKeys(folder: string | null): AgentKey[] {
  const t = useTranslations('topology.agentWork');
  const { rings, read, changed } = useAgentMarks(folder);
  const keys: AgentKey[] = [];
  if (rings.length > 0) keys.push({ shape: 'agentNow', label: t('keyNow') });
  if (read.size > 0) keys.push({ shape: 'agentRead', label: t('keyRead') });
  if (changed.size > 0) keys.push({ shape: 'agentChanged', label: t('keyChanged') });
  return keys;
}

/** What a concept's row says of the agents' work to a person who hears it: the strongest of its marks. */
export function useAgentNotes(folder: string | null): ReadonlyMap<string, string> {
  const t = useTranslations('topology.agentWork');
  const { rings, read, changed } = useAgentMarks(folder);
  return useMemo(() => new Map([
    ...[...read.keys()].map((concept) => [concept, t('keyRead')] as const),
    ...[...changed.keys()].map((concept) => [concept, t('keyChanged')] as const),
    ...rings.map((ring) => [ring.concept, t('keyNow')] as const),
  ]), [rings, read, changed, t]);
}
