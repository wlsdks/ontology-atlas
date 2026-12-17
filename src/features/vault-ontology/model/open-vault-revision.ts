import { useMemo } from 'react';
import type { VaultDoc } from '@/entities/docs-vault';
import type { KnowledgeGraphNode, KnowledgeProjectInsight } from '@/entities/knowledge-graph';
import type { Project } from '@/entities/project';
import { heldFolderOf, useLocalVaultState } from '@/entities/vault-session';
import type { HeldSnapshot } from '@/shared/lib/open-vault/ask-on-snapshot';

/** One revision Rust holds of the open folder: the lists its replies index by position. */
export interface OpenVaultRevision extends HeldSnapshot {
  nodes: readonly KnowledgeGraphNode[];
  /** The manifest's documents, which a documents filter answers about. */
  documents: readonly VaultDoc[];
  /** The projects of the folder, as `useProjects` lists them. */
  projects: readonly Project[];
}

/**
 * Where Rust stands on the open folder. `pending`: it is still being read. `refused`: Rust holds
 * no folder for what the page shows (`no-runtime`: the bundled example, or outside the app);
 * `resendSnapshot` is kept for the screens that offer it and asks nothing, since only Rust
 * numbers revisions now.
 */
export type OpenVaultRevisionState =
  | { status: 'pending' }
  | { status: 'acknowledged'; revision: OpenVaultRevision }
  | { status: 'refused'; code: string; resendSnapshot: () => void };

const PENDING: OpenVaultRevisionState = { status: 'pending' };
const NO_RUNTIME: OpenVaultRevisionState = { status: 'refused', code: 'no-runtime', resendSnapshot: () => undefined };

/**
 * A revision Rust named, with the page's lists of it. A newer one replaces it, so a refusal as
 * `stale-revision` is answered by the next revision's request, never by asking again here: the
 * lists would no longer match the newer positions.
 */
function revisionOf(
  identity: NonNullable<ReturnType<typeof heldFolderOf>>['identity'] & object,
  insight: KnowledgeProjectInsight,
  documents: readonly VaultDoc[],
  projects: readonly Project[],
): OpenVaultRevision {
  return { identity, nodes: insight.nodes, documents, projects, renew: () => Promise.resolve(false) };
}

/**
 * The revision Rust holds of the folder `insight` was made from. Rust names its folder's names
 * itself as it sends each revision (`accept_held`), so nothing is sent from here.
 */
export function useOpenVaultRevisionState(insight: KnowledgeProjectInsight | null): OpenVaultRevisionState {
  const vault = useLocalVaultState('isReloadingSameVault', 'manifest', 'status');
  const usable = vault.status === 'loaded' || vault.isReloadingSameVault;
  const manifest = usable ? vault.manifest : null;
  return useMemo(() => {
    if (!insight || !manifest) return PENDING;
    const held = heldFolderOf(manifest);
    if (!held) return NO_RUNTIME;
    if (!held.identity || held.ontology.nodes.length !== insight.nodes.length) return PENDING;
    return { status: 'acknowledged', revision: revisionOf(held.identity, insight, manifest.docs, held.projects) };
  }, [insight, manifest]);
}
