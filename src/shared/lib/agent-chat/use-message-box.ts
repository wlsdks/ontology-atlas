import { useCallback, useEffect, useState, type SetStateAction } from 'react';

import { useTypedWords } from '../navigation/unsaved-text';
import { EMPTY_CHAT_DRAFT, type ChatDraft } from './chat-drafts';
import { ownWords, seatRequest, takeWordsBack, writeIn, type MessageBox, type SeatedRequest } from './message-box';

export interface DraftStore {
  read: () => ChatDraft;
  write: (draft: ChatDraft) => void;
}

/**
 * The message box of a chat panel. A request handed over from outside goes in once, by its `nonce`, as
 * an adjustment during render: an effect would draw the box without it first.
 *
 * `shownAt` names what a panel that stays mounted shows: the box is read again when it changes, and
 * null, out of sight, takes no request and writes nothing over what another panel of the dock keeps.
 */
export function useMessageBox({ draftStore, prefillRequest, split, shownAt = '' }: {
  draftStore?: DraftStore;
  prefillRequest?: { text: string; nonce: number } | null;
  /** Which part of a request the panel folds away; without it a request stands whole. */
  split?: (text: string) => Pick<SeatedRequest, 'lead' | 'detail'>;
  shownAt?: string | null;
}) {
  const read = () => ({ ...(draftStore?.read() ?? EMPTY_CHAT_DRAFT), shownAt });
  const [state, setState] = useState(read);
  /** How many requests were handed over to this panel, for the focus each brings to the box. */
  const [arrivals, setArrivals] = useState(0);
  const setBox = useCallback((next: (box: MessageBox) => MessageBox) => {
    setState((current) => ({ ...current, box: next(current.box) }));
  }, []);
  const setDraft = useCallback((next: SetStateAction<string>) => {
    setBox((box) => writeIn(box, typeof next === 'function' ? next(box.draft) : next));
  }, [setBox]);
  const requestOf = useCallback((full: string): SeatedRequest => ({ ...(split?.(full) ?? { lead: full, detail: null }), full }), [split]);
  const seat = useCallback((full: string) => setBox((box) => seatRequest(box, requestOf(full))), [requestOf, setBox]);
  const takeBack = useCallback(() => setBox(takeWordsBack), [setBox]);

  if (state.shownAt !== shownAt) setState(shownAt === null ? { ...state, shownAt } : read());
  else if (shownAt !== null && prefillRequest?.text && prefillRequest.nonce !== state.prefillNonce) {
    setState({ ...state, box: seatRequest(state.box, requestOf(prefillRequest.text)), prefillNonce: prefillRequest.nonce });
    setArrivals(arrivals + 1);
  }

  const { box, prefillNonce } = state;
  const isShown = shownAt !== null;
  useEffect(() => {
    if (isShown) draftStore?.write({ box, prefillNonce });
  }, [draftStore, box, isShown, prefillNonce]);
  useTypedWords(isShown && ownWords(box).trim() !== '');
  return { box, arrivals, setBox, setDraft, seat, takeBack };
}
