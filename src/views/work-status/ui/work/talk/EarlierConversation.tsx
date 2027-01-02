import { useContext, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';

import { MessagesUnderWay, TalkBox, useTalkBox } from '@/features/talk-box';
import type { TalkProgramId } from '@/shared/lib/agent-chat/talk/talk-program';
import { cn } from '@/shared/lib/cn';
import { createStrayKey } from '@/shared/lib/keyboard/stray-key';

import { NextStepRow } from '../left/next-step-row';
import { IsPastTalk } from './past-talk';
import { BOXES_CLASS } from './talk-classes';
import { TalkWords, type TalkWordsProps } from './TalkWords';
import type { TaskRests } from './task-rests';

export interface EarlierConversationProps extends Pick<TalkWordsProps, 'of' | 'folder' | 'talk' | 'name' | 'nowMs'> {
  program: TalkProgramId;
  /** `null`: the work cannot go on from here, and `children` say why in the place of the message box. */
  rests: TaskRests | null;
  children: ReactNode;
}

/** Never lower than its parts, so an open file above gives way to a box that grows. */
const GROUND_CLASS = 'flex flex-1 flex-col bg-[color:var(--color-elevated)]';

/** What was said in a task that no agent runs, and under it the box that goes on with it. */
export function EarlierConversation({ program, rests, children, of, folder, talk, name, nowMs }: EarlierConversationProps) {
  const words = { of, folder, talk, name, nowMs };
  if (rests) return <GoingOn program={program} rests={rests} {...words} />;
  return (
    <div data-testid="work-earlier-talk" className={GROUND_CLASS}>
      <IsPastTalk value><TalkWords {...words} isShown /></IsPastTalk>
      {children}
    </div>
  );
}

function GoingOn({ program, rests, ...words }: Omit<EarlierConversationProps, 'rests' | 'children'> & { rests: TaskRests }) {
  const { of, talk: store } = words;
  const { talk } = useSyncExternalStore(store.subscribe, store.read);
  const [boxRef, panelRef] = [useRef<HTMLTextAreaElement>(null), useRef<HTMLDivElement>(null)];
  const [strayKey] = useState(createStrayKey);
  const nextStep = useContext(NextStepRow);
  const box = useTalkBox({ boxKey: of.task, terminal: of.terminal, talk: store, onOpenTerminal: NOTHING, onSentToTerminal: NOTHING, onStart: rests.onStart });
  return (
    <div ref={panelRef} data-testid="work-earlier-talk" className={GROUND_CLASS}>
      <IsPastTalk value>
        <TalkWords {...words} isShown goesOut={box.state.outgoing?.id}>
          {() => (talk ? <MessagesUnderWay isOfWork program={program} box={box} view={talk} /> : null)}
        </TalkWords>
      </IsPastTalk>
      {talk ? (
        <div className={cn(BOXES_CLASS, 'flex-none pb-4 pt-2')}>
          <TalkBox program={program} box={box} view={talk} isAsked={false} inputRef={boxRef} panelRef={panelRef} above={nextStep} rests={rests} strayKey={strayKey} />
        </div>
      ) : null}
    </div>
  );
}

/** No terminal is open there. */
const NOTHING = () => {};
