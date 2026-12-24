import { useTranslations } from 'use-intl';
import { useCallback, useSyncExternalStore } from 'react';
import {
  answerRefreshBrief, answerRevisionStore, buildAnswerRevision, describeWikiProblem, judgeAnswerPage,
  prepareAnswerRefresh, saveAnswerRevision,
} from '@/features/library';
import { codedFailure, failureCodeOf } from '@/shared/lib/failures/failure-code';
import { useFailureSentence, type FailureCopy } from '@/shared/lib/failures/use-failure-sentence';
import type { AnswerReview } from '@/shared/lib/open-vault/library-protocol';

import type { LibraryRequest } from '../agent/use-library-agent';
import { answerDraft } from './answer-draft';
import { changeRewrites, putRewrite, readRewrites, subscribeRewrites, type AnswerRewrite, type RewriteTurn } from './answer-rewrites';

/** A saved new answer, with what takes it back: its draft waits again and the older answer is current. */
export interface AcceptedAnswer {
  slug: string;
  path: string;
  text: string;
  /** Its sources moved while it was being saved, so it may ask for a review at once. */
  needsReview: boolean;
  /** Lets the draft go; until then it stands where the person reads it, so the page never goes blank. */
  settle: () => void;
  putBack: () => void;
}

/** How a turn that did not finish ended, as the session tells it. */
interface TurnEnd {
  outcome: 'completed' | 'cancelled' | 'failed';
  stopReason: string | null;
}

/**
 * Has the connected agent write a saved answer again. The draft waits beside the saved answer until
 * the person takes one: nothing is written before that, and the older file stays afterwards.
 */
export function useAnswerRefresh({ handle, sources, writer, agentLabel, vaultRoot, start, withdraw, lineOf, reviews }: {
  handle: FileSystemDirectoryHandle | null;
  sources: readonly { path: string }[];
  writer: string;
  agentLabel: string;
  vaultRoot: string | null;
  /** Hands the request to write the saved answer `slug` again to the agent. */
  start: (request: LibraryRequest, slug: string) => void;
  /** Takes back a request the agent has not taken yet. */
  withdraw: () => void;
  /** What the conversation shows for the request about the saved answer `slug`. */
  lineOf: (question: string, asks: AnswerReview | null) => string;
  reviews: ReadonlyMap<string, AnswerReview>;
}) {
  const t = useTranslations('library');
  const failureCopy = useFailureSentence();
  /** Every catch below turns a thrown failure into copy here, so no branch can skip the step. */
  const copyOf = useCallback(
    (error: unknown): FailureCopy => failureCopy(error, t('answers.refreshFailed')),
    [failureCopy, t],
  );
  const folder = vaultRoot ?? '';
  const held = useSyncExternalStore(subscribeRewrites, () => readRewrites(folder), () => readRewrites(folder));

  /** Ends `turn` where `rewrite` says, unless another one took its place. */
  const end = useCallback((turn: RewriteTurn, rewrite: AnswerRewrite) => {
    if (readRewrites(folder).turn !== turn) return;
    changeRewrites(folder, { turn: null });
    putRewrite(folder, turn.slug, rewrite);
  }, [folder]);

  const begin = useCallback(async (slug: string) => {
    if (!handle || !vaultRoot || readRewrites(folder).turn) return;
    const turn: RewriteTurn = { slug, asks: reviews.get(slug) ?? readRewrites(folder).bySlug.get(slug)?.asks ?? null, startedAt: Date.now(), writer, snapshot: null };
    changeRewrites(folder, { turn });
    putRewrite(folder, slug, { phase: 'writing', asks: turn.asks, startedAt: turn.startedAt });
    try {
      const snapshot = await prepareAnswerRefresh(answerRevisionStore(handle), slug, sources.map((source) => source.path));
      if (readRewrites(folder).turn !== turn) return;
      turn.snapshot = snapshot;
      start({
        kind: 'refresh',
        shown: lineOf(snapshot.question, turn.asks),
        text: answerRefreshBrief({
          question: snapshot.question, previousSlug: slug, previousText: snapshot.previousText,
          vaultRoot, sources: snapshot.sourcePaths,
        }),
      }, slug);
    } catch (error) {
      end(turn, { phase: 'failed', asks: turn.asks, reason: copyOf(error) });
    }
  }, [copyOf, end, folder, handle, lineOf, reviews, sources, start, vaultRoot, writer]);

  const stop = useCallback(() => {
    const { turn, stop: stopTurn } = readRewrites(folder);
    if (!turn) return;
    // The agent answers a stopped turn itself, and `receive` hears it.
    if (stopTurn) return stopTurn();
    end(turn, { phase: 'stopped', asks: turn.asks });
    withdraw();
  }, [end, folder, withdraw]);

  /** The agent could not be reached, so the request will not be taken. */
  const lose = useCallback(() => {
    const { turn } = readRewrites(folder);
    if (!turn) return;
    end(turn, { phase: 'failed', asks: turn.asks, reason: { sentence: t('answers.band.unreached', { agent: agentLabel }), detail: null } });
    withdraw();
  }, [agentLabel, end, folder, t, withdraw]);

  /** The running turn, once it has something to compare with. */
  const capture = useCallback(() => {
    const { turn } = readRewrites(folder);
    return turn?.snapshot ? turn : null;
  }, [folder]);

  const receive = useCallback((turn: RewriteTurn, response: string | null, { outcome, stopReason }: TurnEnd) => {
    const { asks, snapshot } = turn;
    if (!snapshot) return;
    if (outcome === 'cancelled') return end(turn, { phase: 'stopped', asks });
    if (outcome === 'failed' || !response?.trim()) {
      const reason = stopReason === 'process_exited'
        ? { sentence: t('answers.band.lost', { agent: agentLabel }), detail: null }
        : copyOf(codedFailure('answer-turn-incomplete', stopReason));
      return end(turn, { phase: 'failed', asks, reason });
    }
    void (async () => {
      try {
        const knownSources = snapshot.sourcePaths;
        const page = await judgeAnswerPage(vaultRoot, await buildAnswerRevision({
          ...snapshot, response, writer: turn.writer, now: new Date(), knownSources,
          previousAnswerLine: (link) => t('wiki.answerPage.previous', { link }),
        }), knownSources);
        const fault = page.problems[0];
        if (fault) return end(turn, { phase: 'failed', asks, reason: { sentence: describeWikiProblem(fault, t).sentence, detail: fault.message } });
        end(turn, { phase: 'ready', asks, startedAt: turn.startedAt, draft: await answerDraft(snapshot, page), saving: false, error: null, outdated: false });
      } catch (error) {
        end(turn, { phase: 'failed', asks, reason: copyOf(error) });
      }
    })();
  }, [agentLabel, copyOf, end, t, vaultRoot]);

  const accept = useCallback(async (slug: string): Promise<AcceptedAnswer | null> => {
    const waiting = readRewrites(folder).bySlug.get(slug);
    if (!handle || waiting?.phase !== 'ready' || waiting.saving) return null;
    const { draft } = waiting;
    putRewrite(folder, slug, { ...waiting, saving: true, error: null });
    try {
      const { state } = await saveAnswerRevision(answerRevisionStore(handle), draft.snapshot, draft.page);
      return {
        slug: draft.page.slug, path: draft.page.path, text: draft.page.text,
        needsReview: state === 'saved-needs-review',
        settle: () => putRewrite(folder, slug, null),
        putBack: () => putRewrite(folder, slug, { ...waiting, saving: false, error: null }),
      };
    } catch (error) {
      putRewrite(folder, slug, { ...waiting, saving: false, error: copyOf(error), outdated: failureCodeOf(error) === 'answer-previous-changed' });
      return null;
    }
  }, [copyOf, folder, handle]);

  const dismiss = useCallback((slug: string) => putRewrite(folder, slug, null), [folder]);
  const onStopChange = useCallback((stopTurn: (() => void) | null) => {
    // The conversation's other turns have their own Stop.
    if (stopTurn === null || readRewrites(folder).turn?.snapshot) changeRewrites(folder, { stop: stopTurn });
  }, [folder]);

  return {
    rewrites: held.bySlug,
    /** The answer being written, once its question is known. */
    running: held.turn,
    begin, stop, lose, capture, receive, accept, dismiss, onStopChange,
  };
}
