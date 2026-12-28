import { createContext, useContext, useState, type ReactNode, type Ref } from 'react';

import { CloseButton } from '../controls/close-button';

/** Who stands for the panel while it is hidden. */
export interface AgentDockHost {
  name: string;
  foldLabel: string;
  onFold: () => void;
}

interface TalkHeadProps {
  /** Read out only: the row itself names who the talk is with. */
  title: string;
  /** Who stands for the talk, or what it is about. */
  name: string | null;
  /** Moru stands at the row's right end (`MoruBesideThePanel`), and the panel folds into him. */
  isMoruHere?: boolean;
  actions?: ReactNode;
  closeLabel: string;
  onClose: () => void;
  closeRef?: Ref<HTMLButtonElement>;
  closeTestId: string;
}

/** A talk's head in one row: who it is with, what acts on the whole of it, and what hides it. */
export function TalkHead({ title, name, isMoruHere = false, actions = null, actionsRef, closeLabel, onClose, closeRef, closeTestId }: TalkHeadProps & {
  actionsRef?: Ref<HTMLSpanElement>;
}) {
  return (
    <header data-testid="talk-head" className={`flex h-[var(--chrome-tile-size)] shrink-0 items-center gap-2 ${isMoruHere ? 'pr-14' : ''}`}>
      <h2 className="sr-only">{title}</h2>
      <div className="flex min-w-0 flex-1 items-center">
        {name ? <span data-testid="talk-head-name" title={name} className="min-w-0 truncate text-body-lg font-[var(--font-weight-emphasis)] leading-body-lg text-[color:var(--color-text-primary)]">{name}</span> : null}
      </div>
      <span ref={actionsRef} data-testid="talk-head-actions" className="flex shrink-0 items-center gap-2 empty:hidden">{actions}</span>
      <CloseButton ref={closeRef} folds={isMoruHere} data-testid={closeTestId} label={closeLabel} onClick={onClose} />
    </header>
  );
}

const HeadSlotContext = createContext<HTMLElement | null | undefined>(undefined);

/** Where the head over this conversation takes its actions: null until it is drawn, undefined under no head. */
export const useHeadSlot = () => useContext(HeadSlotContext);

/** The head over a conversation that puts its own actions in it. */
export function TalkUnderHead({ children, ...head }: Omit<TalkHeadProps, 'actions'> & { children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  return (
    <>
      <TalkHead {...head} actionsRef={setSlot} />
      <HeadSlotContext value={slot}>{children}</HeadSlotContext>
    </>
  );
}

/** Where what the talk sends goes, over the message box until the first message; the menu of who answers says it from then on. */
export function TalkSentence({ sentence, action = null }: { sentence: string; action?: ReactNode }) {
  return (
    <p data-testid="talk-sentence" className="shrink-0 break-keep text-label leading-label text-[color:var(--color-text-tertiary)]">
      {sentence}
      {action ? <> {action}</> : null}
    </p>
  );
}
