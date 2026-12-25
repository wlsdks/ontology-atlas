import { useMemo } from 'react';

import { useDataSourceMode } from '@/entities/vault-session';
import type { ChangedConcept, CodeSource, UntoldConcept } from '@/shared/lib/open-vault/evidence-protocol';
import { evidenceStatesOfOpenVault } from '@/shared/lib/open-vault/tauri-open-vault-evidence';
import { sameEntries, useGitAnswer, useOpenFolderRoot, type GitAnswer, type GitQuestion } from './git-answers';
import { useReviewedEvidence } from './reviewed-evidence';

type MapEvidenceState = 'current' | 'stale' | 'unknown';

/** Only `measured` may draw anything but `unknown`; every other value is named in the legend. */
export type MapEvidenceAvailability = 'measured' | 'reading' | 'app-only' | 'unreadable' | 'no-paths';

export interface StaleEvidencePath {
  path: string;
  /** The name the document has it by, when a commit moved it since. */
  citedAs?: string | null;
  gone: boolean;
  changedAt: string | null;
  /** When the concept's own document last changed, the side the code change is measured against. */
  documentChangedAt: string | null;
  /** The commit that last moved `path`, the change Recheck groups the concept under; null for a gone file. */
  commit: string | null;
  /** The repository `path` was looked for in. */
  source: CodeSource;
  /** The concept's own document; null when another document only names it. */
  docSlug: string | null;
  /** The day a person said the document still holds after the file was deleted. */
  reviewedOn?: string;
}

export interface MapEvidence {
  availability: MapEvidenceAvailability;
  states: ReadonlyMap<string, MapEvidenceState>;
  movedPaths: ReadonlyMap<string, string>;
  stalePaths: ReadonlyMap<string, StaleEvidencePath>;
  /** Connected code folders that hold cited code and cannot be read now; an empty root is one the record does not tell. */
  unreached: readonly CodeSource[];
  /** Concepts that cite code and that nothing can be told of, each with the repository that is not reached or whose history is cut short. */
  untold: ReadonlyMap<string, CodeSource>;
}

const UNMEASURED = { states: new Map(), movedPaths: new Map(), stalePaths: new Map(), unreached: [], untold: new Map() } as const;
const APP_ONLY: MapEvidence = { availability: 'app-only', ...UNMEASURED };
const READING: MapEvidence = { availability: 'reading', ...UNMEASURED };
const UNREADABLE: MapEvidence = { availability: 'unreadable', ...UNMEASURED };
const NO_PATHS: MapEvidence = { availability: 'no-paths', ...UNMEASURED };

const CONCEPT_STATES: GitQuestion<MapEvidence> = {
  key: 'concept-states',
  async ask(at, look, folder) {
    const reply = await evidenceStatesOfOpenVault(at, look);
    if (reply.answer === 'history-moving') return 'moving';
    if (reply.answer === 'unreadable') return 'unreadable';
    if (reply.answer === 'no-paths') return { value: NO_PATHS };
    const { nodes } = folder.ontology;
    return { value: measured(reply, (at) => nodes[at]) };
  },
  isSame: (shown, next) =>
    shown.availability === next.availability &&
    sameEntries(shown.states, next.states) &&
    sameEntries(shown.movedPaths, next.movedPaths) &&
    sameEntries(shown.stalePaths, next.stalePaths, sameStalePath) &&
    shown.unreached.length === next.unreached.length &&
    shown.unreached.every((source, at) => source.root === next.unreached[at]!.root) &&
    sameEntries(shown.untold, next.untold, (a, b) => a.root === b.root && a.reached === b.reached),
};

interface Measured {
  current: readonly number[];
  changed: readonly ChangedConcept[];
  untold: readonly UntoldConcept[];
  sources: readonly CodeSource[];
}

function measured(reply: Measured, nodeAt: (at: number) => { id: string; sourceSlug: string; hasOwnDocument: boolean } | undefined): MapEvidence {
  const states = new Map<string, MapEvidenceState>();
  const movedPaths = new Map<string, string>();
  const stalePaths = new Map<string, StaleEvidencePath>();
  for (const at of reply.current) {
    const id = nodeAt(at)?.id;
    if (id !== undefined) states.set(id, 'current');
  }
  for (const { concept, firstPath, source: at, ...stale } of reply.changed) {
    const node = nodeAt(concept);
    const source = reply.sources[at];
    if (!node || !source) continue;
    const { id } = node;
    const docSlug = node.hasOwnDocument ? node.sourceSlug : null;
    states.set(id, 'stale');
    movedPaths.set(id, firstPath ?? stale.path);
    stalePaths.set(id, { ...stale, source, docSlug });
  }
  const untold = new Map<string, CodeSource>();
  for (const { concept, source: at } of reply.untold) {
    const [id, source] = [nodeAt(concept)?.id, reply.sources[at]];
    if (id !== undefined && source) untold.set(id, source);
  }
  const cited = reply.sources.filter((source) => source.cited);
  const unreached = cited.filter((source) => !source.reached);
  const isNoneRead = cited.length > 0 && unreached.length === cited.length;
  return { availability: isNoneRead ? 'unreadable' : 'measured', states, movedPaths, stalePaths, unreached, untold };
}

function sameStalePath(a: StaleEvidencePath, b: StaleEvidencePath): boolean {
  return (
    a.path === b.path &&
    a.citedAs === b.citedAs &&
    a.gone === b.gone &&
    a.changedAt === b.changedAt &&
    a.documentChangedAt === b.documentChangedAt &&
    a.commit === b.commit &&
    a.docSlug === b.docSlug &&
    a.source.root === b.source.root
  );
}

/**
 * How the open folder's concepts stand on the code they cite, judged by Rust with the rule
 * `validate_vault` uses, less what a person reviewed since (`reviewed-evidence.ts`). A concept in no map has nothing to compare. `nodes` are the folder's concepts as
 * the screen has them; with none there is nothing to measure.
 */
export function useMapEvidenceStates({
  nodes,
  enabled,
}: {
  nodes: readonly unknown[] | null | undefined;
  enabled: boolean;
}): MapEvidence {
  const isLocal = useDataSourceMode() === 'local';
  const root = useOpenFolderRoot();
  const hasNodes = Boolean(nodes?.length);
  const answer = useGitAnswer(isLocal && root && enabled && hasNodes ? CONCEPT_STATES : null);
  return useReviewedEvidence(useMemo(() => {
    if (!isLocal || !root) return APP_ONLY;
    if (!enabled) return READING;
    if (!hasNodes) return NO_PATHS;
    return answer.value ?? unmeasured(answer);
  }, [isLocal, root, enabled, hasNodes, answer]));
}

function unmeasured({ status }: GitAnswer<MapEvidence>): MapEvidence {
  return status === 'reading' ? READING : UNREADABLE;
}
