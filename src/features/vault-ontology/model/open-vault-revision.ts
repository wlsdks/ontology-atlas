import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { deriveProjectsFromVault, type VaultDoc } from '@/entities/docs-vault';
import type { KnowledgeGraphNode, KnowledgeProjectInsight } from '@/entities/knowledge-graph';
import type { Project } from '@/entities/project';
import { useLocalVaultState, useVaultIdentityScope } from '@/entities/vault-session';
import { failureCodeOf } from '@/shared/lib/failures/failure-code';
import { readDisplayLocales } from '@/shared/lib/locale-text/locale-display-name';
import {
  NODE_KINDS,
  type GraphSnapshot,
  type NodeKind,
  type OpenVaultIdentity,
} from '@/shared/lib/open-vault/open-vault-protocol';
import type { HeldSnapshot } from '@/shared/lib/open-vault/ask-on-snapshot';
import { sendOpenVaultSnapshot } from '@/shared/lib/open-vault/tauri-open-vault';
import { projectCardOf } from '@/shared/lib/search-match/project-card';

/** One revision Rust holds of the open folder: the lists its replies index by position. */
export interface OpenVaultRevision extends HeldSnapshot {
  nodes: readonly KnowledgeGraphNode[];
  /** The manifest's documents the snapshot was made from, which a documents filter answers about. */
  documents: readonly VaultDoc[];
  /** The projects those documents describe, as `useProjects` lists them. */
  projects: readonly Project[];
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

function nodeKindOf(kind: unknown): NodeKind {
  return typeof kind === 'string' && KNOWN_NODE_KINDS.has(kind) ? (kind as NodeKind) : 'other';
}

/** The insight's concepts, the documents and the projects, O(nodes + documents + projects). */
export function graphSnapshotOf(
  insight: KnowledgeProjectInsight,
  documents: readonly VaultDoc[],
  projects: readonly Project[],
): GraphSnapshot {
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
    nodeKinds: insight.nodes.map((node) => nodeKindOf(node.kind)),
    nodeNames: insight.nodes.map(namesOf),
    nodeSummaries: insight.nodes.map((node) => node.summary ?? ''),
    nodeProjects: insight.nodes.map((node) => node.projectIds.map(positionOfProject)),
    projectIds,
    documentKinds: documents.map((doc) => nodeKindOf(doc.frontmatter?.kind)),
    documentSlugs: documents.map((doc) => doc.slug),
    documentPaths: documents.map((doc) => doc.path),
    documentNames: documents.map(documentNamesOf),
    projects: projects.map(projectCardOf),
  };
}

/** What one snapshot is made of. */
interface SnapshotSource {
  insight: KnowledgeProjectInsight;
  documents: readonly VaultDoc[];
  folderScope: string;
}

type Send = SnapshotSource & {
  sent: Promise<SendOutcome>;
  /** `null` until Rust answers. */
  outcome: SendOutcome | null;
};

/**
 * This window's newest send. Rust holds only the newest snapshot, so an older send answers nothing
 * any more, and an insight the page comes back to is sent again.
 */
let newest: Send | null = null;
const listeners = new Set<() => void>();
/** The folder this window has open and Rust's name for that open; 0 asks for a new one. */
let windowOpen = { folderScope: '', openId: 0 };

function setNewest(send: Send): void {
  newest = send;
  for (const listener of listeners) listener();
}

/** The newest send, when it is the one of `source`. */
function newestOf({ insight, documents, folderScope }: SnapshotSource): Send | null {
  const isSame = newest?.insight === insight && newest.documents === documents && newest.folderScope === folderScope;
  return isSame ? newest : null;
}

/** Hands Rust one snapshot as the next revision of this window's open: its identity, or the refusal's code. */
async function deliver(source: SnapshotSource, projects: readonly Project[]): Promise<OpenVaultIdentity | string> {
  const { insight, documents, folderScope } = source;
  const openId = windowOpen.folderScope === folderScope ? windowOpen.openId : 0;
  try {
    const identity = await sendOpenVaultSnapshot(openId, graphSnapshotOf(insight, documents, projects));
    if (!identity) return 'no-runtime';
    windowOpen = { folderScope, openId: identity.openId };
    return identity;
  } catch (error) {
    const code = failureCodeOf(error) ?? 'snapshot-malformed';
    // Rust no longer knows this open: the next send asks for a new one.
    if (code === 'stale-open' && windowOpen.folderScope === folderScope) windowOpen = { folderScope, openId: 0 };
    return code;
  }
}

/** The revision Rust answered `identity` for; a renewal sends the same snapshot again under its next identity. */
function revisionOf(source: SnapshotSource, projects: readonly Project[], identity: OpenVaultIdentity): OpenVaultRevision {
  let renewing: Promise<boolean> | null = null;
  const revision: OpenVaultRevision = {
    identity,
    nodes: source.insight.nodes,
    documents: source.documents,
    projects,
    renew() {
      const isHeld = () => newest?.outcome?.status === 'acknowledged' && newest.outcome.revision === revision;
      if (!isHeld()) return Promise.resolve(false);
      renewing ??= deliver(source, projects).then((answered) => {
        renewing = null;
        if (typeof answered !== 'string') {
          revision.identity = answered;
          return true;
        }
        if (newest && isHeld()) setNewest({ ...newest, outcome: { status: 'refused', code: answered } });
        return false;
      });
      return renewing;
    },
  };
  return revision;
}

function send(source: SnapshotSource): Promise<SendOutcome> {
  const projects = deriveProjectsFromVault({ docs: source.documents });
  const sent = deliver(source, projects).then(
    (answered): SendOutcome =>
      typeof answered === 'string'
        ? { status: 'refused', code: answered }
        : { status: 'acknowledged', revision: revisionOf(source, projects, answered) },
  );
  setNewest({ ...source, sent, outcome: null });
  void sent.then((outcome) => {
    if (newest?.sent === sent) setNewest({ ...newest, outcome });
  });
  return sent;
}

/**
 * Sends what the page now holds to Rust, as the next revision of this window's open of
 * `folderScope` (a new open when the folder changed), and resolves with how Rust answered. While
 * that stays the newest send, every caller shares it.
 */
export function openVaultRevisionOf(
  insight: KnowledgeProjectInsight,
  documents: readonly VaultDoc[],
  folderScope: string,
): Promise<SendOutcome> {
  const source = { insight, documents, folderScope };
  return newestOf(source)?.sent ?? send(source);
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
  const source = { insight, documents, folderScope };
  const current = newestOf(source);
  return current && current.sent !== refused ? current.sent : send(source);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const newestSend = () => newest;
const noSend = () => null;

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
  const held = useSyncExternalStore(subscribe, newestSend, noSend);

  useEffect(() => {
    if (insight) void openVaultRevisionOf(insight, documents, folderScope);
  }, [insight, documents, folderScope]);

  const current =
    held && held.insight === insight && held.documents === documents && held.folderScope === folderScope ? held : null;
  const refused = current?.outcome?.status === 'refused' ? current.sent : null;
  const resendSnapshot = useCallback(() => {
    if (insight && refused) void resendOpenVaultSnapshot(insight, documents, folderScope, refused);
  }, [insight, documents, folderScope, refused]);

  if (!current?.outcome) return PENDING;
  if (current.outcome.status === 'acknowledged') return current.outcome;
  return { status: 'refused', code: current.outcome.code, resendSnapshot };
}

const PENDING: OpenVaultRevisionState = { status: 'pending' };

/** The revision Rust holds for `insight`, once it has answered; `null` while pending or refused. */
export function useOpenVaultRevision(insight: KnowledgeProjectInsight | null): OpenVaultRevision | null {
  const state = useOpenVaultRevisionState(insight);
  return state.status === 'acknowledged' ? state.revision : null;
}
