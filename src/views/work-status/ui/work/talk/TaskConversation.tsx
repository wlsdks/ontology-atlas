import { useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';

import { MessagesUnderWay, TalkBox, talkBoxes, underWayOf, useTalkBox } from '@/features/talk-box';
import type { TalkProgramId } from '@/shared/lib/agent-chat/talk/talk-program';
import { cn } from '@/shared/lib/cn';
import { createStrayKey } from '@/shared/lib/keyboard/stray-key';
import { shownInTalk, TaskAnswer, type TaskAnswerView } from '@/widgets/work-monitor';

import { NextStepRow } from '../left/next-step-row';
import { BOXES_CLASS } from './talk-classes';
import type { TaskRests } from './task-rests';
import { TalkSeat, TalkStands } from './TalkSeat';
import { TalkWords, type TalkWordsProps } from './TalkWords';
import { TaskFolder } from './use-shown-command';

export interface TaskConversationProps extends Omit<TalkWordsProps, 'goesOut' | 'children'> {
  program: TalkProgramId;
  answer: TaskAnswerView;
  titleRef: RefObject<HTMLHeadingElement | null>;
  focusFile: () => boolean;
  /** While the agent opens the conversation again: where what stands there was said. */
  saidIn?: TalkWordsProps['of'];
  /** A dialog that only its terminal shows waits for the person. */
  isAskedInTerminal: boolean;
  onOpenTerminal: () => void;
  onSentToTerminal: () => void;
  rests: TaskRests | null;
}

/** What was said to one agent and what it said and did, over its terminal, with what it does now at the foot. */
export function TaskConversation({ program, of, folder, talk: store, name, isShown, answer, titleRef, file, focusFile, saidIn, isAskedInTerminal, onOpenTerminal, onSentToTerminal, rests, nowMs }: TaskConversationProps) {
  const { talk } = useSyncExternalStore(store.subscribe, store.read);
  const isHere = talk !== null;
  const nextStep = useContext(NextStepRow);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const box = useTalkBox({ boxKey: of.task, terminal: of.terminal, talk: store, onOpenTerminal, onSentToTerminal, onStart: rests?.onStart });
  useEffect(() => {
    if (!isShown) talkBoxes.looked(of.task);
  }, [isShown, of]);
  const focusTalk = useCallback(() => boxRef.current?.focus({ preventScroll: true }), []);
  const [strayKey] = useState(createStrayKey);
  const focusAfterCard = useCallback(() => {
    strayKey.keyboardMoves();
    focusTalk();
  }, [strayKey, focusTalk]);
  useEffect(() => {
    const focused = document.activeElement;
    // The terminal had the keyboard, or was to get it from the task's row that was pressed, or the person turned here by the switch, or nothing has it any more.
    const isHandedOn = focused === document.body || focused?.closest('[data-terminal], [data-row-button], [data-talk-switch]') != null;
    if (isShown && isHere && isHandedOn && !focused?.closest('[data-work-talk]')) focusTalk();
  }, [isShown, isHere, focusTalk]);
  const card = shownInTalk(answer);
  const isAsked = answer.asks.length > 0;
  return (
    <div ref={panelRef} data-testid="work-talk" data-work-talk hidden={!isShown} className={cn('absolute inset-0 z-1 min-h-0 flex-col bg-[color:var(--color-elevated)]', isShown && 'flex')}>
      <TalkWords of={saidIn ?? of} folder={folder} talk={store} name={name} isShown={isShown} file={file} nowMs={nowMs} goesOut={box.state.outgoing?.id}>
        {(isAnswered) => talk ? (
          <>
            <TaskFolder value={folder}><TalkStands talk={talk} nowMs={nowMs} isAnswered={isAnswered} isMessageUnderWay={underWayOf(box.state, talk.sending).length > 0} onOpenTerminal={onOpenTerminal} /></TaskFolder>
            <MessagesUnderWay isOfWork program={program} box={box} view={talk} />
          </>
        ) : null}
      </TalkWords>
      <div className={cn(BOXES_CLASS, 'flex min-h-0 flex-none shrink flex-col gap-2 pb-4 pt-2')}>
        {isShown ? <TaskAnswer view={answer} terminal={null} focusBelow={focusAfterCard} titleRef={titleRef} focusFile={focusFile} /> : null}
        {talk && (card === null || card === 'late') ? <TaskFolder value={folder}><TalkSeat talk={talk} isAskedInTerminal={isAskedInTerminal} nowMs={nowMs} onOpenTerminal={onOpenTerminal} /></TaskFolder> : null}
        {talk ? <TalkBox program={program} box={box} view={talk} isAsked={isAsked} above={isShown ? nextStep : null} rests={rests} inputRef={boxRef} panelRef={panelRef} strayKey={strayKey} /> : null}
      </div>
    </div>
  );
}
