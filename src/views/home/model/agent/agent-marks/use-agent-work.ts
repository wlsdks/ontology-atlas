import { useEffect, useMemo } from 'react';

import { buildChatNodeIndex, type KnowledgeGraphNode } from '@/entities/knowledge-graph';
import type { AgentActivityStatus } from '@/entities/vault-session';
import type { OpenVaultIdentity } from '@/shared/lib/open-vault/open-vault-protocol';
import { useGitLook } from '@/shared/lib/open-vault/git-look';
import type { AcpSessionTold } from '@/widgets/acp-chat-panel';

import type { TurnReport } from './agent-work';
import { agentWork } from './agent-work-of-page';

/** Passes on what a conversation tells, whichever screen it is told on; null once its panel is gone. */
export function followSession(agent: Pick<TurnReport, 'agentId' | 'agentName' | 'runtimeId' | 'folder'>, told: AcpSessionTold | null): void {
  if (told === null) agentWork.gone(agent.folder, agent.agentId);
  else agentWork.report({ ...agent, sessionId: told.sessionId, running: told.status === 'thinking', events: told.events, pending: told.pending });
}

interface AgentWorkScreen {
  folder: string | null;
  nodes: readonly KnowledgeGraphNode[] | null | undefined;
  at: OpenVaultIdentity | null;
  heartbeat: AgentActivityStatus | null | undefined;
  /** The concept whose panel is open. */
  openConcept: string | null;
}

/** Tells the folder's agents' marks what this screen knows: the concepts, the open one, and an agent outside the app. */
export function useAgentWorkOnScreen({ folder, nodes, at, heartbeat, openConcept }: AgentWorkScreen): void {
  const look = useGitLook();
  const ids = useMemo(() => (nodes ? buildChatNodeIndex(nodes) : null), [nodes]);
  useEffect(() => {
    if (folder && ids) agentWork.setGraph(folder, { ids, at, look });
  }, [folder, ids, at, look]);
  useEffect(() => {
    if (!folder) return undefined;
    return () => agentWork.leaveGraph(folder);
  }, [folder]);

  const told = heartbeat?.valid && !heartbeat.stale ? heartbeat.heartbeat : null;
  const name = told?.agent ?? null;
  const slug = told?.focus.ontologySlug ?? null;
  const toldAtMs = told ? Date.parse(told.updatedAt) : 0;
  useEffect(() => {
    if (folder) agentWork.setOutside(folder, name && slug ? { name, slug, toldAtMs } : null);
  }, [folder, name, slug, toldAtMs]);

  useEffect(() => {
    if (!folder || !openConcept) return undefined;
    agentWork.conceptOpened(folder, openConcept);
    // What changed while its panel stood open was in front of the person too.
    return () => agentWork.conceptOpened(folder, openConcept);
  }, [folder, openConcept]);
}
