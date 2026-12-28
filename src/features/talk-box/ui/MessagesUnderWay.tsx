import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { withoutPictureLines } from '@/shared/lib/agent-chat/chat-pictures';
import { nameOfProgram, type TalkProgramId } from '@/shared/lib/agent-chat/talk/talk-program';
import type { TalkView, WhyNotEntered } from '@/shared/contract/task-asks';
import { spelledOutInProse } from '@/shared/lib/agent-chat/spelled-out';
import { cn } from '@/shared/lib/cn';
import { ChatRequest, isShortRequest } from '@/shared/ui/agent-dock/chat-message';

import type { TalkBoxState } from '../model/talk-boxes';
import { OpenTerminal } from './OpenTerminal';
import type { TalkBoxHandle } from './use-talk-box';

interface UnderWay {
  id: string;
  text: string;
  is: { kind: 'going' } | { kind: 'not-told' } | { kind: 'not-entered'; why: WhyNotEntered };
}

/** The messages that no line of the conversation has yet, the one sent first first. */
export function underWayOf({ outgoing, left, returned }: Pick<TalkBoxState, 'outgoing' | 'left' | 'returned'>, sending: TalkView['sending']): UnderWay[] {
  const shown: UnderWay[] = [];
  if (sending && sending.state.kind !== 'sent' && sending.state.kind !== 'command-entered' && sending.id !== returned) {
    const { state } = sending;
    shown.push({ id: sending.id, text: sending.text, is: state.kind === 'not-entered' || state.kind === 'not-told' ? state : { kind: 'going' } });
  }
  if (left && left.id !== sending?.id) shown.push({ id: left.id, text: left.text, is: left.isGone ? { kind: 'not-told' } : { kind: 'not-entered', why: left.why } });
  if (outgoing && outgoing.id !== sending?.id) shown.push({ id: outgoing.id, text: outgoing.text, is: outgoing.is === 'not-told' ? { kind: 'not-told' } : { kind: 'going' } });
  return shown;
}

/** A turn runs, or waits for an answer: what is sent now waits for its end. */
export const isTurnOpen = ({ stands }: Pick<TalkView, 'stands'>): boolean => stands === 'works' || stands === 'asks' || stands === 'asks-elsewhere';

/** Marks a message that the agent takes up once its turn is over. */
export function QueuedMark() {
  const t = useTranslations('talkBox');
  return <p data-testid="talk-queued" className="px-3 text-label leading-label text-[color:var(--color-text-tertiary)]">{t('next')}</p>;
}

/** Nothing of it was typed, or what was typed went with the program. */
const LEAVES_NO_TEXT: ReadonlySet<WhyNotEntered> = new Set(['gone', 'nothing-holds']);

function Trouble({ onOpenTerminal, children }: { onOpenTerminal: () => void; children: ReactNode }) {
  return (
    <div role="status" data-testid="talk-under-way-trouble" className="flex items-center gap-2 px-3 text-body leading-body text-[color:var(--color-text-secondary)]">
      <p className="min-w-0 break-keep">{children}</p>
      <OpenTerminal onPress={onOpenTerminal} />
    </div>
  );
}

const NONE: readonly never[] = [];

/** What was written here and not said back yet, at the end of the conversation. */
export function MessagesUnderWay({ box, view, rowOf = null, waiting = NONE, program = 'claude-code' }: {
  box: Pick<TalkBoxHandle, 'state' | 'openTerminal'>;
  view: Pick<TalkView, 'sending' | 'stands'>;
  /** The message whose row the conversation draws already; only what went wrong with it is said here. */
  rowOf?: string | null;
  /** What the agent has and takes up once its turn is over, first first, where the conversation has no row for it. */
  waiting?: readonly { id: string; text: string }[];
  program?: TalkProgramId;
}) {
  const t = useTranslations('talkBox');
  const isQueued = isTurnOpen(view);
  const going = underWayOf(box.state, view.sending).filter(({ id, is }) => id !== rowOf || is.kind !== 'going');
  const shown: UnderWay[] = [...waiting.filter(({ id }) => going.every((one) => one.id !== id)).map((one) => ({ ...one, is: { kind: 'going' as const } })), ...going];
  return shown.map(({ id, text, is }) => (
    <div key={id} data-testid="talk-under-way" data-is={is.kind} className="flex flex-col gap-3">
      {id === rowOf ? null : (
        <ChatRequest isTitle={isShortRequest(text)} className={cn(is.kind !== 'not-told' && 'opacity-60')}>
          <span className="line-clamp-12 wrap-anywhere">{spelledOutInProse(withoutPictureLines(text))}</span>
        </ChatRequest>
      )}
      {is.kind === 'going' && isQueued ? <QueuedMark /> : null}
      {is.kind === 'not-told' ? <Trouble onOpenTerminal={box.openTerminal}>{t('notConfirmed')}</Trouble> : null}
      {is.kind === 'not-entered' ? <Trouble onOpenTerminal={box.openTerminal}>{t(`why.${is.why}`, { program: nameOfProgram(program) })}{LEAVES_NO_TEXT.has(is.why) ? null : ` ${t('mayStand')}`}</Trouble> : null}
    </div>
  ));
}
