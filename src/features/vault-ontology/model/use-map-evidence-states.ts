import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useDataSourceMode, useLocalVault } from '@/entities/vault-session';
import type { VaultDoc } from '@/entities/docs-vault';
import type { KnowledgeGraphNode } from '@/entities/knowledge-graph';
import { buildEvidenceConcepts, resolveEvidenceStates, type EvidenceConceptInput } from '@/shared/lib/git/evidence-states';
import { EVIDENCE_TEXT_CHUNK, movedEvidencePairs, unchangedEvidencePairs } from '@/shared/lib/git/evidence-verdict.mjs';
import { selectOpenVaultHandle } from '@/shared/lib/vault-folder/select-open-vault-handle';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { gitEvidenceTextPairs } from '@/shared/lib/git/tauri-git';
import { askGitDates, resetKeptGitDates, sameDates, useGitHistoryMoves, type GitDates } from './kept-git-dates';

type MapEvidenceState = 'current' | 'stale' | 'unknown';

/** Only `measured` may draw anything but `unknown`; every other value is named in the legend. */
export type MapEvidenceAvailability = 'measured' | 'reading' | 'app-only' | 'unreadable' | 'no-paths';

export interface StaleEvidencePath {
  path: string;
  gone: boolean;
  changedAt: string | null;
  /** When the concept's own document last changed, the side the code change is measured against. */
  documentChangedAt: string | null;
  /** The commit that last moved `path`, the change Recheck groups the concept under; null for a gone file. */
  commit: string | null;
}

export interface MapEvidence {
  availability: MapEvidenceAvailability;
  states: ReadonlyMap<string, MapEvidenceState>;
  movedPaths: ReadonlyMap<string, string>;
  stalePaths: ReadonlyMap<string, StaleEvidencePath>;
}

const EMPTY_DOCS: readonly VaultDoc[] = [];
const NO_STATES: ReadonlyMap<string, MapEvidenceState> = new Map();
const NO_PATHS: ReadonlyMap<string, string> = new Map();
const NO_STALE_PATHS: ReadonlyMap<string, StaleEvidencePath> = new Map();
const NO_CONCEPTS: ReturnType<typeof buildEvidenceConcepts> = [];

/**
 * The dates, and the moved files whose only change since their concept's document
 * is in comments, imports or whitespace (`unchangedEvidencePairs`, the rule `validate_vault` uses).
 */
interface EvidenceAnswer {
  documents: GitDates['documents'];
  code: GitDates['code'];
  unchangedPairs: ReadonlySet<string>;
}

/** Stale-while-revalidate: a screen that mounts reads the folder's last answer at once and asks Git again in the background. Only a successful read replaces the answer, and only when it differs; a folder Git refuses loses it. */
const answers = new Map<string, { key: string; answer: EvidenceAnswer; order: number }>();
/** The run each question is in, joined only while it waits for the very dates a new ask would get. */
const inFlight = new Map<string, { dating: Promise<GitDates | null>; answer: Promise<EvidenceAnswer | null> }>();
let runsStarted = 0;
const NO_UNCHANGED_PAIRS: ReadonlySet<string> = new Set();
const answerListeners = new Set<() => void>();

function subscribeToAnswers(listener: () => void): () => void {
  answerListeners.add(listener);
  return () => answerListeners.delete(listener);
}

/**
 * Each pair's last verdict, kept under the history both sides were read in and the stamp of the
 * working file. An unreached verdict is never kept, so another read may reach it.
 */
const pairVerdicts = new Map<string, { history: string; verdicts: Map<string, { stamp: string; unchanged: boolean }> }>();
/** Normalizing gives the main thread back after this long. */
const NORMALIZE_SLICE_MS = 8;

const yieldToMainThread = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const pairKey = (pair: { commit: string; path: string }) => `${pair.commit}\0${pair.path}`;

/**
 * Re-reads each file the dates call moved, at its concept document's newest commit and on disk,
 * one chunk per call until every pair is judged, the order `validate_vault` reads them in. A pair
 * judged before is read again only when its file changed. A chunk that fails leaves its pairs moved.
 */
async function readUnchangedPairs(
  rootPath: string,
  concepts: readonly EvidenceConceptInput[],
  dates: GitDates,
): Promise<ReadonlySet<string>> {
  const pairs = movedEvidencePairs(concepts, dates.documents, dates.code);
  if (pairs.length === 0) return NO_UNCHANGED_PAIRS;
  const unchanged = new Set<string>();
  const kept = pairVerdicts.get(rootPath);
  // Only the pairs this folder asks about now are remembered.
  const verdicts = new Map<string, { stamp: string; unchanged: boolean }>();
  const toRead: typeof pairs = [];
  for (const pair of pairs) {
    const known = kept?.history === dates.history ? kept.verdicts.get(pairKey(pair)) : undefined;
    if (!known || known.stamp !== dates.stamps.get(pair.path)) {
      toRead.push(pair);
      continue;
    }
    verdicts.set(pairKey(pair), known);
    if (known.unchanged) unchanged.add(pairKey(pair));
  }
  for (let start = 0; start < toRead.length; start += EVIDENCE_TEXT_CHUNK) {
    let readings: Awaited<ReturnType<typeof gitEvidenceTextPairs>> = null;
    try {
      readings = await gitEvidenceTextPairs(rootPath, toRead.slice(start, start + EVIDENCE_TEXT_CHUNK));
    } catch {
      readings = null;
    }
    let sliceStart = performance.now();
    for (const reading of readings ?? []) {
      if (typeof reading.before !== 'string' || typeof reading.after !== 'string') continue;
      const isUnchanged = unchangedEvidencePairs([reading]).size > 0;
      if (isUnchanged) unchanged.add(pairKey(reading));
      const stamp = dates.stamps.get(reading.path);
      if (stamp) verdicts.set(pairKey(reading), { stamp, unchanged: isUnchanged });
      if (performance.now() - sliceStart >= NORMALIZE_SLICE_MS) {
        await yieldToMainThread();
        sliceStart = performance.now();
      }
    }
  }
  if (dates.history !== null) pairVerdicts.set(rootPath, { history: dates.history, verdicts });
  return unchanged;
}

function revalidate(
  key: string,
  rootPath: string,
  repoPaths: string[],
  vaultPaths: string[],
  concepts: readonly EvidenceConceptInput[],
): Promise<EvidenceAnswer | null> {
  const dating = askGitDates(rootPath, vaultPaths, repoPaths);
  const running = inFlight.get(key);
  if (running?.dating === dating) return running.answer;
  runsStarted += 1;
  const order = runsStarted;
  const answer = dating
    .catch((error: unknown) => {
      // Git says the folder has no history to read any more: its old dates are nobody's.
      if (answers.delete(rootPath)) for (const listener of answerListeners) listener();
      throw error;
    })
    .then(async (dates) => {
      if (!dates) return null;
      // Published once, after the re-read, so a comment-only file never flashes stale.
      return publish(rootPath, key, order, {
        documents: dates.documents,
        code: dates.code,
        unchangedPairs: await readUnchangedPairs(rootPath, concepts, dates),
      });
    })
    .catch(() => null)
    .finally(() => {
      if (inFlight.get(key)?.dating === dating) inFlight.delete(key);
    });
  inFlight.set(key, { dating, answer });
  return answer;
}

/** Shows `answer` unless a later run already answered; an equal answer keeps the object on screen. */
function publish(rootPath: string, key: string, order: number, answer: EvidenceAnswer): EvidenceAnswer {
  const shown = answers.get(rootPath);
  if (shown && shown.order > order) return shown.answer;
  const isShown = shown?.key === key && sameAnswer(shown.answer, answer);
  answers.set(rootPath, { key, order, answer: isShown ? shown.answer : answer });
  if (!isShown) for (const listener of answerListeners) listener();
  return isShown ? shown.answer : answer;
}

function sameAnswer(a: EvidenceAnswer, b: EvidenceAnswer): boolean {
  return (
    sameDates(a.documents, b.documents) &&
    sameDates(a.code, b.code) &&
    a.unchangedPairs.size === b.unchangedPairs.size &&
    [...a.unchangedPairs].every((pair) => b.unchangedPairs.has(pair))
  );
}

/** Builds the concepts, and hands back the last ones while a save changed none of them. */
function createConceptsBuilder(): typeof buildEvidenceConcepts {
  let last = NO_CONCEPTS;
  return (docs, nodes) => {
    const built = buildEvidenceConcepts(docs, nodes);
    const isSame = built.length === last.length && built.every((concept, at) => sameConcept(concept, last[at]!));
    if (!isSame) last = built;
    return last;
  };
}

function sameConcept(a: EvidenceConceptInput, b: EvidenceConceptInput): boolean {
  return (
    a.id === b.id &&
    a.docPath === b.docPath &&
    a.evidencePaths.length === b.evidencePaths.length &&
    a.evidencePaths.every((path, at) => path === b.evidencePaths[at])
  );
}

/** Test seam: forget every answer and walk between cases. */
export function resetSharedEvidenceWalk(): void {
  resetKeptGitDates();
  answers.clear();
  inFlight.clear();
  pairVerdicts.clear();
}

export function useMapEvidenceStates({
  nodes,
  enabled,
}: {
  nodes: readonly KnowledgeGraphNode[] | null | undefined;
  enabled: boolean;
}): MapEvidence {
  const mode = useDataSourceMode();
  const vault = useLocalVault('handle', 'lastLoadedAt', 'manifest', 'status');
  const handle = mode === 'local' ? selectOpenVaultHandle(vault.status, vault.handle) : null;
  const docs = (mode === 'local' ? vault.manifest?.docs : null) ?? EMPTY_DOCS;
  const nativeRootPath = handle ? (getTauriVaultRootPath(handle) ?? null) : null;

  // Nothing is built without a loaded folder or for a view that draws no evidence.
  const measurable = enabled && nativeRootPath !== null;
  const [buildConcepts] = useState(createConceptsBuilder);
  const concepts = useMemo(
    () =>
      measurable
        ? buildConcepts(
            docs,
            (nodes ?? []).map((node) => ({
              id: node.id,
              docSlug: node.hasOwnDocument === false ? null : (node.evidenceIds[0] ?? null),
            })),
          )
        : NO_CONCEPTS,
    [measurable, buildConcepts, docs, nodes],
  );
  const noPaths = useMemo(() => concepts.every((concept) => concept.evidencePaths.length === 0), [concepts]);
  const repoPaths = useMemo(() => [...new Set(concepts.flatMap((concept) => concept.evidencePaths))].sort(), [concepts]);
  const vaultPaths = useMemo(
    () => concepts.map((concept) => concept.docPath).filter((path): path is string => path != null).sort(),
    [concepts],
  );

  const key = useMemo(
    () => (nativeRootPath ? [nativeRootPath, repoPaths.join('\n'), vaultPaths.join('\n')].join('\0') : ''),
    [nativeRootPath, repoPaths, vaultPaths],
  );
  // While a walk runs, the last answer stands; with none yet, the screen reads.
  const walked = useSyncExternalStore(
    subscribeToAnswers,
    () => {
      const stored = nativeRootPath ? answers.get(nativeRootPath) : undefined;
      return stored?.key === key ? stored.answer : null;
    },
    () => null,
  );
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const loadedAt = vault.lastLoadedAt;
  const historyMoves = useGitHistoryMoves(measurable ? nativeRootPath : null);
  useEffect(() => {
    if (!enabled || !nativeRootPath || noPaths) return;
    let cancelled = false;
    void revalidate(key, nativeRootPath, repoPaths, vaultPaths, concepts).then((answer) => {
      if (!cancelled) setFailedKey(answer ? null : key);
    });
    return () => {
      cancelled = true;
    };
    // A new read of the folder asks again: a document or a commit may have changed the answer.
  }, [enabled, nativeRootPath, noPaths, key, repoPaths, vaultPaths, concepts, loadedAt, historyMoves]);

  const reading = walked === null && failedKey !== key;
  return useMemo<MapEvidence>(() => {
    if (!nativeRootPath) return unmeasured('app-only');
    if (!enabled) return unmeasured('reading');
    if (noPaths) return unmeasured('no-paths');
    if (reading) return unmeasured('reading');
    if (!walked) return unmeasured('unreadable');
    const resolved = resolveEvidenceStates(concepts, walked.documents, walked.code, walked.unchangedPairs);
    const states = new Map<string, MapEvidenceState>();
    for (const id of resolved.current) states.set(id, 'current');
    for (const id of resolved.stale) states.set(id, 'stale');
    for (const id of resolved.missing) states.set(id, 'stale');
    const movedPaths = new Map<string, string>();
    const stalePaths = new Map<string, StaleEvidencePath>();
    for (const row of resolved.rows) {
      if (states.get(row.id) !== 'stale') continue;
      const path = row.moved[0]?.path ?? row.gone[0];
      if (path) movedPaths.set(row.id, path);
      const gone = row.gone[0];
      const moved = newestMoved(row.moved);
      const documentChangedAt = row.docChangedAt;
      if (moved) stalePaths.set(row.id, { path: moved.path, gone: false, changedAt: moved.changedAt, documentChangedAt, commit: walked.code.get(moved.path)?.lastCommit ?? null });
      else if (gone) stalePaths.set(row.id, { path: gone, gone: true, changedAt: null, documentChangedAt, commit: null });
    }
    return { availability: 'measured', states, movedPaths, stalePaths };
  }, [nativeRootPath, enabled, noPaths, reading, walked, concepts]);
}

/** The cited file that moved last, the first one on a tie: its change is the concept's newest cause. O(files). */
export function newestMoved<T extends { changedAt: string }>(moved: readonly T[]): T | undefined {
  let newest: T | undefined;
  for (const file of moved) if (!newest || Date.parse(file.changedAt) > Date.parse(newest.changedAt)) newest = file;
  return newest;
}

function unmeasured(availability: Exclude<MapEvidenceAvailability, 'measured'>): MapEvidence {
  return { availability, states: NO_STATES, movedPaths: NO_PATHS, stalePaths: NO_STALE_PATHS };
}
