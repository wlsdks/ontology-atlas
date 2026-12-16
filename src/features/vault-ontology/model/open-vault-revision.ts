import { useCallback, useEffect, useState } from 'react';
import type { VaultDoc } from '@/entities/docs-vault';
import type { KnowledgeGraphNode, KnowledgeProjectInsight } from '@/entities/knowledge-graph';
import { useLocalVaultState, useVaultIdentityScope } from '@/entities/vault-session';
import { failureCodeOf } from '@/shared/lib/failures/failure-code';
import { readDisplayLocales } from '@/shared/lib/locale-text/locale-display-name';
import {
  NODE_KINDS,
  type GraphSnapshot,
  type NodeKind,
  type OpenVaultIdentity,
} from '@/shared/lib/open-vault/open-vault-protocol';
import { sendOpenVaultSnapshot } from '@/shared/lib/open-vault/tauri-open-vault';

/**
 * One revision Rust holds of the open folder: the concepts and the documents its replies index by
 * position.
 */
export interface OpenVaultRevision {
  identity: OpenVaultIdentity;
  nodes: readonly KnowledgeGraphNode[];
  /** The manifest's documents the snapshot was made from, which a documents filter answers about. */
  documents: readonly VaultDoc[];
}

/**
 * Where Rust stands on one insight. `pending`: sent, not yet answered. `refused`: Rust or the bridge
 * refused it with `code` (`no-runtime` outside the app); `resendSnapshot` sends it once more.
 */
export type OpenVaultRevisionState =
  | { status: 'pending' }
  | { status: 'acknowledged'; revision: OpenVaultRevision }
  | { status: 'refused'; code: string; resendSnapshot: () => void };

type SendOutcome = { status: 'acknowledged'; revision: OpenVaultRevision } | { status: 'refused'; code: string };

const KNOWN_NODE_KINDS: ReadonlySet<string> = new Set(NODE_KINDS);

/** Every name search matches, the title first, then the display name and each locale's name. */
function namesOf(node: KnowledgeGraphNode): string[] {
  const names = [node.title];
  if (node.display !== undefined) names.push(node.display);
  for (const name of Object.values(node.displayLocales ?? {})) names.push(name);
  return names;
}

/** What the documents tree matches by name: the title, then every `display_<locale>`. */
function documentNamesOf(doc: VaultDoc): string[] {
  return [doc.title, ...Object.values(readDisplayLocales(doc.frontmatter) ?? {})];
}

/** The insight's concepts and the documents as positions and kind bytes, O(nodes + documents). */
export function graphSnapshotOf(insight: KnowledgeProjectInsight, documents: readonly VaultDoc[]): GraphSnapshot {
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
  return {
    nodeIds: insight.nodes.map((node) => node.id),
    nodeKinds: insight.nodes.map((node) => (KNOWN_NODE_KINDS.has(node.kind) ? node.kind as NodeKind : 'other')),
    nodeNames: insight.nodes.map(namesOf),
    nodeSummaries: insight.nodes.map((node) => node.summary ?? ''),
    nodeProjects: insight.nodes.map((node) => node.projectIds.map(positionOfProject)),
    projectIds,
    documentSlugs: documents.map((doc) => doc.slug),
    documentPaths: documents.map((doc) => doc.path),
    documentNames: documents.map(documentNamesOf),
  };
}

const sentByInsight = new WeakMap<KnowledgeProjectInsight, Promise<SendOutcome>>();
/** The folder this window has open and Rust's name for that open; 0 asks for a new one. */
let windowOpen = { folderScope: '', openId: 0 };

function send(
  insight: KnowledgeProjectInsight,
  documents: readonly VaultDoc[],
  folderScope: string,
): Promise<SendOutcome> {
  const openId = windowOpen.folderScope === folderScope ? windowOpen.openId : 0;
  const sent = sendOpenVaultSnapshot(openId, graphSnapshotOf(insight, documents)).then(
    (identity): SendOutcome => {
      if (!identity) return { status: 'refused', code: 'no-runtime' };
      windowOpen = { folderScope, openId: identity.openId };
      return { status: 'acknowledged', revision: { identity, nodes: insight.nodes, documents } };
    },
    (error: unknown): SendOutcome => {
      const code = failureCodeOf(error) ?? 'snapshot-malformed';
      // Rust no longer knows this open: the next send asks for a new one.
      if (code === 'stale-open' && windowOpen.folderScope === folderScope) windowOpen = { folderScope, openId: 0 };
      return { status: 'refused', code };
    },
  );
  sentByInsight.set(insight, sent);
  return sent;
}

/**
 * Sends each insight to Rust once, as the next revision of this window's open of `folderScope`
 * (a new open when the folder changed), and resolves with how Rust answered.
 */
export function openVaultRevisionOf(
  insight: KnowledgeProjectInsight,
  documents: readonly VaultDoc[],
  folderScope: string,
): Promise<SendOutcome> {
  return sentByInsight.get(insight) ?? send(insight, documents, folderScope);
}

/**
 * Sends the insight again after the send `refused` was refused; a send that already replaced it
 * is returned instead, so any number of presses on one refusal send once.
 */
export function resendOpenVaultSnapshot(
  insight: KnowledgeProjectInsight,
  documents: readonly VaultDoc[],
  folderScope: string,
  refused: Promise<SendOutcome>,
): Promise<SendOutcome> {
  const current = sentByInsight.get(insight);
  if (current && current !== refused) return current;
  return send(insight, documents, folderScope);
}

const NO_DOCUMENTS: readonly VaultDoc[] = [];

/** The manifest documents the insight was derived from, under the same rule `useVaultOntology` follows. */
function useInsightDocuments(): readonly VaultDoc[] {
  const vault = useLocalVaultState('isReloadingSameVault', 'manifest', 'status');
  const usable = vault.status === 'loaded' || vault.isReloadingSameVault;
  return usable && vault.manifest ? vault.manifest.docs : NO_DOCUMENTS;
}

/** Where Rust stands on `insight`, with a re-send once it is refused; `pending` before any answer. */
export function useOpenVaultRevisionState(insight: KnowledgeProjectInsight | null): OpenVaultRevisionState {
  const folderScope = useVaultIdentityScope();
  const documents = useInsightDocuments();
  const [settled, setSettled] = useState<{
    insight: KnowledgeProjectInsight;
    sent: Promise<SendOutcome>;
    outcome: SendOutcome;
  } | null>(null);
  const [resent, setResent] = useState<{ insight: KnowledgeProjectInsight; sent: Promise<SendOutcome> } | null>(null);
  const resending = resent && resent.insight === insight ? resent.sent : null;

  useEffect(() => {
    if (!insight) return;
    let current = true;
    const asked = resending ?? openVaultRevisionOf(insight, documents, folderScope);
    void asked.then((outcome) => {
      if (current) setSettled({ insight, sent: asked, outcome });
    });
    return () => {
      current = false;
    };
  }, [insight, documents, folderScope, resending]);

  const answered = settled && settled.insight === insight && (!resending || settled.sent === resending) ? settled : null;
  const resendSnapshot = useCallback(() => {
    if (!insight || !answered) return;
    setResent({ insight, sent: resendOpenVaultSnapshot(insight, documents, folderScope, answered.sent) });
  }, [insight, documents, folderScope, answered]);

  if (!answered) return PENDING;
  if (answered.outcome.status === 'acknowledged') return answered.outcome;
  return { status: 'refused', code: answered.outcome.code, resendSnapshot };
}

const PENDING: OpenVaultRevisionState = { status: 'pending' };

/** The revision Rust holds for `insight`, once it has answered; `null` while pending or refused. */
export function useOpenVaultRevision(insight: KnowledgeProjectInsight | null): OpenVaultRevision | null {
  const state = useOpenVaultRevisionState(insight);
  return state.status === 'acknowledged' ? state.revision : null;
}
