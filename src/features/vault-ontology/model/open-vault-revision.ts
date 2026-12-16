import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { deriveProjectsFromVault, type VaultDoc } from '@/entities/docs-vault';
import type { KnowledgeGraphNode, KnowledgeProjectInsight } from '@/entities/knowledge-graph';
import type { Project } from '@/entities/project';
import { useLocalVaultState, useVaultIdentityScope } from '@/entities/vault-session';
import { failureCodeOf } from '@/shared/lib/failures/failure-code';
import type { HeldSnapshot } from '@/shared/lib/open-vault/ask-on-snapshot';
import type { OpenVaultIdentity } from '@/shared/lib/open-vault/open-vault-protocol';
import { sendOpenVaultChange, sendOpenVaultSnapshot } from '@/shared/lib/open-vault/tauri-open-vault';

import { changeBetween, graphSnapshotOf, type SnapshotLists } from './open-vault-snapshot';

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

/** What Rust holds of this window's open: the lists its newest revision was made of. */
interface Held {
  identity: OpenVaultIdentity;
  lists: SnapshotLists;
  /** Each project id sent since the last whole snapshot, and its position there. */
  projectIds: ReadonlyMap<string, number>;
  wholeBytes: number;
  /** The bytes of every change sent since that snapshot. */
  changeBytes: number;
}

/** `null` until a whole snapshot is taken, and after any refusal: the next send is then whole. */
let held: Held | null = null;

const projectsByDocument = new WeakMap<VaultDoc, readonly Project[]>();

/** The projects `documents` describe, each made once per document, so an unchanged one is the same object. */
function projectsOf(documents: readonly VaultDoc[]): Project[] {
  return documents.flatMap((doc) => {
    let projects = projectsByDocument.get(doc);
    if (!projects) projectsByDocument.set(doc, (projects = deriveProjectsFromVault({ docs: [doc] })));
    return projects;
  });
}

let delivery: Promise<unknown> = Promise.resolve();

/**
 * Hands Rust the next revision of this window's open: its identity, or the refusal's code. Behind
 * every earlier delivery, since a change is made against what Rust holds by then.
 */
function deliver(source: SnapshotSource, projects: readonly Project[], isWhole = false): Promise<OpenVaultIdentity | string> {
  const delivered = delivery.then(async () => {
    const lists = { nodes: source.insight.nodes, documents: source.documents, projects };
    return (isWhole ? null : await deliverChange(source.folderScope, lists)) ?? deliverWhole(source.folderScope, lists);
  });
  delivery = delivered.catch(() => undefined);
  return delivered;
}

/** `null` when the folder has to go whole: nothing is held to change, too much changed, or Rust refused. */
async function deliverChange(folderScope: string, lists: SnapshotLists): Promise<OpenVaultIdentity | null> {
  const base = held;
  if (!base || windowOpen.folderScope !== folderScope || windowOpen.openId !== base.identity.openId) return null;
  held = null;
  try {
    const difference = changeBetween(base, lists);
    if (difference === 'same') {
      held = { ...base, lists };
      return base.identity;
    }
    // The changes so far cost a whole snapshot; a new one also lets go of project ids no concept names.
    if (difference === 'whole' || base.changeBytes > base.wholeBytes) return null;
    const sent = await sendOpenVaultChange(base.identity, difference.change);
    if (!sent) return null;
    held = { ...base, lists, projectIds: difference.projectIds, identity: sent.identity, changeBytes: base.changeBytes + sent.bytes };
    return sent.identity;
  } catch (error) {
    if (failureCodeOf(error) === 'stale-open') windowOpen = { folderScope, openId: 0 };
    return null;
  }
}

async function deliverWhole(folderScope: string, lists: SnapshotLists): Promise<OpenVaultIdentity | string> {
  const openId = windowOpen.folderScope === folderScope ? windowOpen.openId : 0;
  held = null;
  try {
    const snapshot = graphSnapshotOf(lists);
    const sent = await sendOpenVaultSnapshot(openId, snapshot);
    if (!sent) return 'no-runtime';
    windowOpen = { folderScope, openId: sent.identity.openId };
    const projectIds = new Map(snapshot.projectIds.map((id, position) => [id, position]));
    held = { identity: sent.identity, lists, projectIds, wholeBytes: sent.bytes, changeBytes: 0 };
    return sent.identity;
  } catch (error) {
    const code = failureCodeOf(error) ?? 'snapshot-malformed';
    // Rust no longer knows this open: the next send asks for a new one.
    if (code === 'stale-open' && windowOpen.folderScope === folderScope) windowOpen = { folderScope, openId: 0 };
    return code;
  }
}

/** The revision Rust answered `identity` for; a renewal sends the same folder again, whole, under its next identity. */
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
      renewing ??= deliver(source, projects, true).then((answered) => {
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
  const projects = projectsOf(source.documents);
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
