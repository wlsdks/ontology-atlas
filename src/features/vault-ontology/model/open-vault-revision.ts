import { useEffect, useState } from 'react';
import type { KnowledgeGraphNode, KnowledgeProjectInsight } from '@/entities/knowledge-graph';
import { useVaultIdentityScope } from '@/entities/vault-session';
import {
  NODE_KINDS,
  RELATION_KINDS,
  type GraphSnapshot,
  type NodeKind,
  type OpenVaultIdentity,
  type RelationKind,
} from '@/shared/lib/open-vault/open-vault-protocol';
import { sendOpenVaultSnapshot } from '@/shared/lib/open-vault/tauri-open-vault';

/** One revision Rust holds of the open folder, and the nodes its replies index by position. */
export interface OpenVaultRevision {
  identity: OpenVaultIdentity;
  nodes: readonly KnowledgeGraphNode[];
}

const KNOWN_NODE_KINDS: ReadonlySet<string> = new Set(NODE_KINDS);
const KNOWN_RELATION_KINDS: ReadonlySet<string> = new Set(RELATION_KINDS);

/** Every name search matches, the title first, then the display name and each locale's name. */
function namesOf(node: KnowledgeGraphNode): string[] {
  const names = [node.title];
  if (node.display !== undefined) names.push(node.display);
  for (const name of Object.values(node.displayLocales ?? {})) names.push(name);
  return names;
}

/** The insight as positions and kind bytes, O(nodes + relations); a relation to a missing node is left out. */
export function graphSnapshotOf(insight: KnowledgeProjectInsight): GraphSnapshot {
  const positionById = new Map(insight.nodes.map((node, position) => [node.id, position]));
  const projectIds: string[] = [];
  const projectPosition = new Map<string, number>();
  const positionOfProject = (id: string) => {
    let position = projectPosition.get(id);
    if (position === undefined) {
      position = projectIds.length;
      projectIds.push(id);
      projectPosition.set(id, position);
    }
    return position;
  };
  const relations = insight.edges.flatMap((edge) => {
    const from = positionById.get(edge.from);
    const to = positionById.get(edge.to);
    return from === undefined || to === undefined ? [] : [{ from, to, type: edge.type }];
  });
  return {
    nodeIds: insight.nodes.map((node) => node.id),
    nodeKinds: insight.nodes.map((node) => (KNOWN_NODE_KINDS.has(node.kind) ? node.kind as NodeKind : 'other')),
    nodeNames: insight.nodes.map(namesOf),
    nodeSummaries: insight.nodes.map((node) => node.summary ?? ''),
    nodeProjects: insight.nodes.map((node) => node.projectIds.map(positionOfProject)),
    projectIds,
    relationFrom: relations.map((relation) => relation.from),
    relationTo: relations.map((relation) => relation.to),
    relationKinds: relations.map((relation) =>
      KNOWN_RELATION_KINDS.has(relation.type) ? relation.type as RelationKind : 'other',
    ),
  };
}

const revisionByInsight = new WeakMap<KnowledgeProjectInsight, Promise<OpenVaultRevision | null>>();
/** The folder this window has open and Rust's name for that open; 0 asks for a new one. */
let windowOpen = { folderScope: '', openId: 0 };

/**
 * Sends each insight to Rust once, as the next revision of this window's open of `folderScope`
 * (a new open when the folder changed), and resolves with that revision; `null` outside the app
 * or when Rust refused it, so a caller answers by itself.
 */
export function openVaultRevisionOf(
  insight: KnowledgeProjectInsight,
  folderScope: string,
): Promise<OpenVaultRevision | null> {
  const sent = revisionByInsight.get(insight);
  if (sent) return sent;
  const openId = windowOpen.folderScope === folderScope ? windowOpen.openId : 0;
  const revision = sendOpenVaultSnapshot(openId, graphSnapshotOf(insight))
    .then((identity) => {
      if (!identity) return null;
      windowOpen = { folderScope, openId: identity.openId };
      return { identity, nodes: insight.nodes };
    })
    .catch(() => null);
  revisionByInsight.set(insight, revision);
  return revision;
}

/** The revision Rust holds for `insight`, once it has answered; `null` before that or outside the app. */
export function useOpenVaultRevision(insight: KnowledgeProjectInsight | null): OpenVaultRevision | null {
  const folderScope = useVaultIdentityScope();
  const [held, setHeld] = useState<{ insight: KnowledgeProjectInsight; revision: OpenVaultRevision | null } | null>(null);
  useEffect(() => {
    if (!insight) return;
    let current = true;
    void openVaultRevisionOf(insight, folderScope).then((revision) => {
      if (current) setHeld({ insight, revision });
    });
    return () => {
      current = false;
    };
  }, [insight, folderScope]);
  return held && held.insight === insight ? held.revision : null;
}
