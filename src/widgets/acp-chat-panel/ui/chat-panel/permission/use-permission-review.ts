import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';

import { buildOntologyChangeSet } from '@/entities/knowledge-graph';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { createStrayKey } from '@/shared/lib/keyboard/stray-key';
import { EXIT_WINDOW_MS, useHeldValue } from '@/shared/lib/render-timing/use-presence';
import { MOTION } from '@/shared/motion';

import type { ChatT, SessionState } from '../chat-panel-props';
import { holdFor } from '@/shared/lib/scheduling/delays';

export function usePermissionReview({
  pending,
  inputRef,
  setDraft,
  t,
}: {
  pending: SessionState['pending'];
  inputRef: RefObject<HTMLTextAreaElement | null>;
  setDraft: Dispatch<SetStateAction<string>>;
  t: ChatT;
}) {
  const pendingHeld = useHeldValue(
    pending,
    pending?.request.toolCallId ?? pending?.request.filePath ?? null,
  );
  const pendingHeldChangeSet = useMemo(
    () =>
      pendingHeld?.request.reviewKind === 'ontology-write' && pendingHeld.request.toolName
        ? buildOntologyChangeSet(pendingHeld.request.toolName, pendingHeld.request.rawInput)
        : null,
    [pendingHeld],
  );
  const [deferredPermission, setDeferredPermission] = useState<typeof pending>(null);
  const livePendingRef = useRef(pending);
  useLayoutEffect(() => { livePendingRef.current = pending; }, [pending]);
  const permissionDeferred = pending !== null && deferredPermission === pending;

  const [declinedIds, setDeclinedIds] = useState<ReadonlySet<string>>(() => new Set());
  const askedAgain = pending?.lostAnswers ? pending.request.toolCallId ?? null : null;
  const declinedToolIds = useMemo(
    () => (askedAgain === null ? declinedIds : new Set([...declinedIds].filter((id) => id !== askedAgain))),
    [askedAgain, declinedIds],
  );

  const focusIntent = useFocusIntent();
  const [composerFocusRequest, setComposerFocusRequest] = useState(0);
  const requestComposerFocus = useCallback(() => setComposerFocusRequest((count) => count + 1), []);
  /** The transcript marks a refused tool call the same way whichever screen answered it. */
  const noteDeclined = useCallback(
    (request: { toolCallId?: string | null; options: ReadonlyArray<{ optionId: string; kind: string }> }, optionId: string | null) => {
      const chosen = request.options.find((option) => option.optionId === optionId);
      const declined = optionId === null || chosen?.kind === 'reject_once' || chosen?.kind === 'reject_always';
      const id = request.toolCallId;
      if (!id) return;
      setDeclinedIds((current) => {
        if (current.has(id) === declined) return current;
        const next = new Set(current);
        if (declined) next.add(id);
        else next.delete(id);
        return next;
      });
    },
    [],
  );
  const [strayKey] = useState(createStrayKey);
  /** The keyboard goes from a card that was answered to the box. */
  const moveToComposer = useCallback(() => {
    strayKey.keyboardMoves();
    requestComposerFocus();
  }, [requestComposerFocus, strayKey]);
  const noteVerdict = useCallback(
    (request: Parameters<typeof noteDeclined>[0], optionId: string | null) => {
      noteDeclined(request, optionId);
      moveToComposer();
    },
    [moveToComposer, noteDeclined],
  );
  const [answerHold, setAnswerHold] = useState(0);
  useEffect(() => {
    if (answerHold === 0) return;
    const id = holdFor(() => setAnswerHold(0), EXIT_WINDOW_MS + MOTION.settle.duration * 1000);
    return () => id();
  }, [answerHold]);
  const pendingForCard = useMemo(
    () => (pendingHeld
      ? {
          ...pendingHeld,
          resolve: (optionId: string | null) => {
            // Closed before the answer goes out: Running's press in the same frame finds nothing open.
            if (livePendingRef.current === pendingHeld) livePendingRef.current = null;
            noteVerdict(pendingHeld.request, optionId);
            pendingHeld.resolve(optionId);
            setAnswerHold((count) => count + 1);
          },
          ...(pendingHeld.choose ? {
            choose: (picked: Parameters<NonNullable<typeof pendingHeld.choose>>[0]) => {
              if (livePendingRef.current === pendingHeld) livePendingRef.current = null;
              moveToComposer();
              pendingHeld.choose?.(picked);
            },
          } : {}),
        }
      : null),
    [moveToComposer, noteVerdict, pendingHeld],
  );
  const requestCorrection = () => {
    if (!pendingHeld || livePendingRef.current !== pendingHeld) return;
    const rejected = pendingHeld.request.options.find((option) => option.kind === 'reject_once');
    const correction = t('permission.correctionDraft', {
      task: pendingHeld.origin?.task?.outcome ?? pendingHeld.origin?.turn?.text ?? '',
      target: pendingHeldChangeSet?.items.map((item) => item.target).join(', ') ?? pendingHeld.request.toolName ?? '',
      requestId: String(pendingHeld.request.requestId ?? pendingHeld.request.toolCallId ?? ''),
    });
    livePendingRef.current = null;
    noteVerdict(pendingHeld.request, rejected?.optionId ?? null);
    pendingHeld.resolve(rejected?.optionId ?? null);
    setAnswerHold((count) => count + 1);
    setDeferredPermission(null);
    setDraft((existing) => existing.trim() ? `${existing}\n\n${correction}` : correction);
    strayKey.keyboardMoves();
    focusIntent.focus(inputRef);
  };
  /**
   * Another screen answered the open request: the same answer and transcript mark as the card's,
   * but no receipt hold and no focus moved into this conversation, which the person is not looking at.
   */
  const answerElsewhere = (answered: NonNullable<SessionState['pending']>, optionId: string | null) => {
    // Resolved first: a send that throws leaves the request open, so the press can be tried again.
    answered.resolve(optionId);
    livePendingRef.current = null;
    noteDeclined(answered.request, optionId);
    setDeferredPermission(null);
  };
  /** Whether `candidate` is still the request this conversation holds open. */
  const isOpenHere = (candidate: NonNullable<SessionState['pending']>) => livePendingRef.current === candidate;
  /** Stopping the turn leaves its open question unanswered rather than refused. */
  const dropPending = () => {
    const request = livePendingRef.current;
    livePendingRef.current = null;
    request?.resolve(null);
    setDeferredPermission(null);
  };
  return {
    pendingHeld,
    pendingHeldChangeSet,
    pendingForCard,
    setDeferredPermission,
    livePendingRef,
    permissionDeferred,
    declinedToolIds,
    composerFocusRequest,
    requestComposerFocus,
    strayKey,
    moveToComposer,
    answerHold,
    requestCorrection,
    answerElsewhere,
    isOpenHere,
    dropPending,
  };
}
