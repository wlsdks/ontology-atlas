import { useTranslations } from 'use-intl';
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import {
  answerRefreshBrief, answerRevisionStore, buildAnswerRevision,
  judgeAnswerPage, prepareAnswerRefresh, saveAnswerRevision, type AnswerPageResult, type AnswerRefreshSnapshot,
} from '@/features/library';
import { codedFailure } from '@/shared/lib/failures/failure-code';
import { useFailureSentence, type FailureCopy } from '@/shared/lib/failures/use-failure-sentence';
import { readNoteTexts, type NoteText } from '@/shared/lib/vault-folder/native-vault/tauri-note-texts';

import type { LibraryRequest } from '../agent/use-library-agent';

interface RefreshTurn {
  id: number;
  snapshot: AnswerRefreshSnapshot;
  writer: string;
}

/** The proposed page, and both pages as the folder reads them, so the comparison draws no text of its own reading. */
interface AnswerProposal extends AnswerPageResult {
  notes: { before: NoteText; after: NoteText };
}

interface RefreshState {
  phase: 'idle' | 'preparing' | 'running' | 'review' | 'saving';
  snapshot: AnswerRefreshSnapshot | null;
  proposal: AnswerProposal | null;
  /**
   * Not a string: a `FailureCopy` carries the translated sentence and keeps English where only a
   * developer looks, so a raw message cannot be shown.
   */
  error: FailureCopy | null;
}

const INITIAL: RefreshState = { phase: 'idle', snapshot: null, proposal: null, error: null };

/**
 * A folder's refresh. It outlives the page while its turn runs, so a person who leaves while the
 * agent waits on its card and answers it on return sees the review there; once nothing runs, the
 * page that goes takes it along.
 */
interface FolderRefresh {
  state: RefreshState;
  generation: { current: number };
  pending: { current: RefreshTurn | null };
  locked: { current: boolean };
  listeners: Set<() => void>;
}

const refreshes = new Map<string, FolderRefresh>();

function subscribeRefresh(folder: string, listener: () => void) {
  const entry = folderRefresh(folder);
  entry.listeners.add(listener);
  return () => { entry.listeners.delete(listener); };
}

function writeRefresh(folder: string, next: RefreshState | ((current: RefreshState) => RefreshState)) {
  const entry = folderRefresh(folder);
  entry.state = typeof next === 'function' ? next(entry.state) : next;
  entry.listeners.forEach((listener) => listener());
}

/** A page going takes its folder's refresh along unless a turn of it still runs. */
function releaseRefresh(folder: string) {
  const entry = refreshes.get(folder);
  if (entry && entry.pending.current === null && !entry.locked.current) refreshes.delete(folder);
}

function folderRefresh(folder: string): FolderRefresh {
  let entry = refreshes.get(folder);
  if (!entry) {
    entry = { state: INITIAL, generation: { current: 0 }, pending: { current: null }, locked: { current: false }, listeners: new Set() };
    refreshes.set(folder, entry);
  }
  return entry;
}

export function useAnswerRefresh({ handle, sources, writer, vaultRoot, start, lineOf }: {
  handle: FileSystemDirectoryHandle | null;
  sources: readonly { path: string }[];
  writer: string;
  vaultRoot: string | null;
  start: (request: LibraryRequest) => void;
  /** What the conversation shows for the request about the saved answer `slug`. */
  lineOf: (slug: string, question: string) => string;
}) {
  const t = useTranslations('library');
  const failureCopy = useFailureSentence();
  /** Every catch below turns a thrown failure into copy here, so no branch can skip the step. */
  const copyOf = useCallback(
    (error: unknown): FailureCopy => failureCopy(error, t('answers.refreshFailed')),
    [failureCopy, t],
  );
  const folder = vaultRoot ?? '';
  const state = useSyncExternalStore(
    useCallback((listener: () => void) => subscribeRefresh(folder, listener), [folder]),
    () => folderRefresh(folder).state,
    () => INITIAL,
  );
  const setState = useCallback(
    (next: RefreshState | ((current: RefreshState) => RefreshState)) => writeRefresh(folder, next),
    [folder],
  );
  useEffect(() => () => releaseRefresh(folder), [folder]);

  const begin = useCallback(async (slug: string) => {
    const { generation, pending, locked } = folderRefresh(folder);
    if (!handle || !vaultRoot || locked.current) return;
    locked.current = true;
    const id = ++generation.current;
    pending.current = null;
    setState({ ...INITIAL, phase: 'preparing' });
    try {
      const snapshot = await prepareAnswerRefresh(answerRevisionStore(handle), slug, sources.map((source) => source.path));
      if (generation.current !== id) return;
      pending.current = { id, snapshot, writer };
      setState({ phase: 'running', snapshot, proposal: null, error: null });
      start({
        kind: 'refresh',
        shown: lineOf(slug, snapshot.question),
        text: answerRefreshBrief({
          question: snapshot.question, previousSlug: slug, previousText: snapshot.previousText,
          vaultRoot, sources: snapshot.sourcePaths,
        }),
      });
    } catch (error) {
      if (generation.current === id) setState({ ...INITIAL, error: copyOf(error) });
    } finally { locked.current = false; }
  }, [copyOf, folder, handle, lineOf, setState, sources, start, vaultRoot, writer]);

  const capture = useCallback(() => folderRefresh(folder).pending.current, [folder]);
  const receive = useCallback((turn: RefreshTurn, response: string | null, outcome: string) => {
    const { generation, pending } = folderRefresh(folder);
    if (generation.current !== turn.id || pending.current !== turn) return;
    pending.current = null;
    if (outcome !== 'completed' || !response?.trim()) {
      setState({ phase: 'idle', snapshot: turn.snapshot, proposal: null, error: copyOf(codedFailure('answer-turn-incomplete', outcome)) });
      return;
    }
    void (async () => {
      const knownSources = turn.snapshot.sourcePaths;
      let next: RefreshState;
      try {
        const draft = await buildAnswerRevision({
          ...turn.snapshot, response, writer: turn.writer, now: new Date(), knownSources,
          previousAnswerLine: (link) => t('wiki.answerPage.previous', { link }),
        });
        const [before, after] = await readNoteTexts([turn.snapshot.previousText, draft.text]);
        next = { phase: 'review', snapshot: turn.snapshot, proposal: { ...await judgeAnswerPage(vaultRoot, draft, knownSources), notes: { before: before!, after: after! } }, error: null };
      } catch (error) {
        next = { phase: 'idle', snapshot: turn.snapshot, proposal: null, error: copyOf(error) };
      }
      if (generation.current === turn.id) setState(next);
    })();
  }, [copyOf, folder, setState, t, vaultRoot]);

  const save = useCallback(async () => {
    const { generation, locked } = folderRefresh(folder);
    if (!handle || !state.snapshot || !state.proposal || state.proposal.problems.length || locked.current) return null;
    const id = generation.current;
    locked.current = true;
    setState((current) => ({ ...current, phase: 'saving', error: null }));
    try {
      const result = await saveAnswerRevision(answerRevisionStore(handle), state.snapshot, state.proposal);
      if (generation.current === id) setState(INITIAL);
      return result;
    } catch (error) {
      if (generation.current === id) setState((current) => ({ ...current, phase: 'review', error: copyOf(error) }));
      return null;
    } finally { locked.current = false; }
  }, [copyOf, folder, handle, setState, state.proposal, state.snapshot]);

  const dismiss = useCallback(() => {
    const { generation, pending, locked } = folderRefresh(folder);
    if (locked.current) return;
    generation.current += 1;
    pending.current = null;
    setState(INITIAL);
  }, [folder, setState]);

  return { ...state, begin, capture, receive, save, dismiss };
}
