import { useEffect, useMemo, type Dispatch, type RefObject, type SetStateAction } from 'react';

import {
  buildTalkPresentationTrace,
  type TalkMapIntent,
  type TalkPresentationIntent,
  type TalkPresentationScene,
  type KnownRelations,
} from '@/features/agent-talk';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { useHeldValue } from '@/shared/lib/render-timing/use-presence';
import { oneLine } from '@/shared/lib/agent-request/data-block';

import { EMPTY_KNOWN_RELATIONS, EMPTY_KNOWN_SLUGS } from './empty-known-names';
import type { ChatT, SessionState } from './chat-panel-props';

/** The button that opens the presentation. It leaves while one is open, so focus waits for it to come back. */
const OFFER = 'offer';

interface PresentationOptions {
  presentationIntent: TalkPresentationIntent | null;
  presentationRequest: string | null;
  status: SessionState['status'];
  events: SessionState['events'];
  knownSlugs?: ReadonlySet<string>;
  knownRelations?: KnownRelations;
  lastUserEventIndex: number;
  presentationOpen: boolean;
  setPresentationOpen: Dispatch<SetStateAction<boolean>>;
  presentationSceneIndex: number;
  setPresentationSceneIndex: Dispatch<SetStateAction<number>>;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  setHistoryOpen: Dispatch<SetStateAction<boolean>>;
  /** Puts a sentence of the app's in the message box. */
  seat: (request: string) => void;
  onMapIntent?: (intent: TalkMapIntent) => void;
  onPresentationVisibilityChange?: (visible: boolean) => void;
  t: ChatT;
}

export function usePresentation({
  presentationIntent,
  presentationRequest,
  status,
  events,
  knownSlugs,
  knownRelations,
  lastUserEventIndex,
  presentationOpen,
  setPresentationOpen,
  presentationSceneIndex,
  setPresentationSceneIndex,
  inputRef,
  setHistoryOpen,
  seat,
  onMapIntent,
  onPresentationVisibilityChange,
  t,
}: PresentationOptions) {
  const focusIntent = useFocusIntent();
  const presentationResult = useMemo(
    () => buildTalkPresentationTrace({
      intent: presentationIntent,
      expectedUserText: presentationRequest,
      sessionStatus: status,
      events,
      knownSlugs: knownSlugs ?? EMPTY_KNOWN_SLUGS,
      knownRelations: knownRelations ?? EMPTY_KNOWN_RELATIONS,
    }),
    [events, knownRelations, knownSlugs, presentationIntent, presentationRequest, status],
  );
  const presentationTrace = presentationResult.status === 'ready' ? presentationResult : null;
  const latestUserEvent = events[lastUserEventIndex];
  const currentTurnIsPresentationRequest = latestUserEvent?.kind === 'user'
    && latestUserEvent.text.trim() === presentationRequest?.trim();
  const presentationBlocked = presentationIntent !== null
    && currentTurnIsPresentationRequest
    && status === 'ready'
    && events.some((event) => event.kind === 'agent' && event.text.trim().length > 0)
    && presentationResult.status === 'blocked'
    ? presentationResult
    : null;
  const presentationKey = presentationTrace?.scenes.map((scene) => scene.id).join('|') ?? null;
  const heldPresentationTrace = useHeldValue(presentationTrace, presentationKey);
  const presentationVisible = presentationOpen && presentationTrace !== null;
  useEffect(() => {
    if (!presentationOpen || presentationTrace !== null) return;
    onPresentationVisibilityChange?.(false);
  }, [onPresentationVisibilityChange, presentationOpen, presentationTrace]);
  useEffect(
    () => () => onPresentationVisibilityChange?.(false),
    [onPresentationVisibilityChange],
  );
  const activePresentationIndex = presentationTrace
    ? Math.min(presentationSceneIndex, presentationTrace.scenes.length - 1)
    : 0;
  const focusPresentationScene = (index: number) => {
    if (!presentationTrace) return;
    const bounded = Math.min(Math.max(index, 0), presentationTrace.scenes.length - 1);
    const scene = presentationTrace.scenes[bounded];
    setPresentationSceneIndex(bounded);
    onMapIntent?.({ kind: 'focus', ...scene.focus });
  };
  const openPresentation = () => {
    if (!presentationTrace) return;
    setHistoryOpen(false);
    setPresentationOpen(true);
    onPresentationVisibilityChange?.(true);
    focusPresentationScene(0);
  };
  const closePresentation = () => {
    setPresentationOpen(false);
    onPresentationVisibilityChange?.(false);
    focusIntent.focus(OFFER);
  };
  const askAboutPresentationScene = (scene: TalkPresentationScene) => {
    setPresentationOpen(false);
    onPresentationVisibilityChange?.(false);
    seat(t('presentation.askPrompt', {
      title: scene.title ? oneLine(scene.title) : t('presentation.sceneFallback', { current: activePresentationIndex + 1 }),
    }));
    focusIntent.focus(inputRef);
  };
  return {
    presentationOfferRef: focusIntent.target(OFFER),
    presentationTrace,
    heldPresentationTrace,
    presentationBlocked,
    presentationVisible,
    activePresentationIndex,
    focusPresentationScene,
    openPresentation,
    closePresentation,
    askAboutPresentationScene,
  };
}
