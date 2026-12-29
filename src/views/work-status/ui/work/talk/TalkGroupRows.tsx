import { createContext, Fragment, memo, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import type { Components } from 'react-markdown';
import { useTranslations } from 'use-intl';

import { spelledOut, spelledOutInProse } from '@/features/agent-talk';
import { QueuedMark } from '@/features/talk-box';
import { withoutPictureLines } from '@/shared/lib/agent-chat/chat-pictures';
import { MessagePictures } from '@/shared/ui/agent-dock/message-pictures';
import { cn } from '@/shared/lib/cn';
import { isExternalHttpUrl } from '@/shared/lib/desktop-shell/tauri-external-link';
import { useClockTime } from '@/shared/lib/locale-text/use-clock-time';
import { Button } from '@/shared/ui';
import { CHAT_ANSWER_CLASS, ChatRequest, isShortRequest } from '@/shared/ui/agent-dock/chat-message';
import { ChatMarkdown } from '@/shared/ui/chat-markdown/chat-markdown';
import { CHAT_MARKDOWN } from '@/shared/ui/chat-markdown/chat-markdown-classes';
import { chatMarkdownFrames } from '@/shared/ui/chat-markdown/chat-markdown-frames';
import { Address } from '@/shared/ui/chat-markdown/plan-text';
import { controlClass } from '@/shared/ui/control-class';

import type { TalkGroup, TalkRow } from '../../../model/talk/talk-rows';
import { AskedThing } from '../answer/AskedThing';
import { AnswerFoot } from '../pass/AnswerFoot';
import { OpenedBy, StepRows } from './StepRows';
import { useMissingKeys } from './past-talk';
import { CODE_CLASS, STEP_CLASS } from './talk-classes';
import type { TalkOf } from './use-agent-talk';
import { useShownCommand } from './use-shown-command';

/** A link to the web leads there; a picture and any other address are there to be read, and nothing is loaded. */
const ADDRESSES: Components = {
  a: ({ href = '', children }) =>
    isExternalHttpUrl(href) ? <a href={href} target="_blank" rel="noreferrer">{children}</a> : <>{children}{String(children) === href ? null : <Address of={href} />}</>,
  img: ({ alt, src }) => <>{alt}<Address of={String(src ?? '')} /></>,
};

export function useTalkMarkdown(): Components {
  const t = useTranslations('agentTalk');
  return useMemo(() => ({ ...chatMarkdownFrames({ copy: t('codeCopy'), copied: t('codeCopied') }), ...ADDRESSES }), [t]);
}

/** A message to the agent, wherever it was written; a long one shows its first lines and opens. */
const Said = memo(function Said({ text, added, isJoined }: { text: string; added: string | null; isJoined: boolean }) {
  const t = useTranslations('workStatus.conversation');
  const [isWhole, setIsWhole] = useState(false);
  const [isCut, setIsCut] = useState(false);
  const words = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const element = words.current;
    if (!element || isWhole) return undefined;
    const observer = new ResizeObserver(() => setIsCut(element.scrollHeight > element.clientHeight + 1));
    observer.observe(element);
    return () => observer.disconnect();
  }, [isWhole, text]);
  return (
    <ChatRequest data-testid="talk-person" isTitle={isShortRequest(withoutPictureLines(text))} isJoined={isJoined} pictures={<MessagePictures text={text} />}>
      <span ref={words} className={cn('block wrap-anywhere', !isWhole && 'line-clamp-12')}>{spelledOutInProse(withoutPictureLines(text))}</span>
      {isCut && !isWhole ? <Button size="xs" variant="outline" data-testid="talk-all-words" className="mt-2" onClick={() => setIsWhole(true)}>{t('allWords')}</Button> : null}
      {added === null ? null : <Added text={added} />}
    </ChatRequest>
  );
});

/** Atlas put it behind the person's words and it went out with them, so it is told apart and can be read. */
function Added({ text }: { text: string }) {
  const t = useTranslations('workStatus.conversation');
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <button type="button" data-testid="talk-added" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)} className={controlClass({ shape: 'link', tone: 'default', hoverInk: 'strong', className: 'mt-1 flex gap-1 text-label' })}>
        <ChevronRight aria-hidden size={12} className={cn('flex-none transition-transform duration-[var(--motion-fast)] motion-reduce:transition-none', isOpen && 'rotate-90')} />
        {t('addedReport')}
      </button>
      {isOpen ? <span data-testid="talk-added-text" className="mt-1 block text-label leading-label text-[color:var(--color-text-secondary)] wrap-anywhere">{text}</span> : null}
    </>
  );
}

function Picks({ picks }: { picks: Extract<TalkRow, { kind: 'picks' }>['picks'] }) {
  return (
    <ChatRequest data-testid="talk-picks" isTitle={false}>
      <span className="grid gap-2">
      {picks.map(({ question, answer }) => (
        <span key={question} className="block">
          <span className="block text-body leading-body text-[color:var(--color-text-secondary)]">{spelledOut(question)}</span>
          <span className="block">{spelledOut(answer)}</span>
        </span>
      ))}
      </span>
    </ChatRequest>
  );
}

function Record({ said, about, isBackInTerminal }: Extract<TalkRow, { kind: 'record' }>) {
  const t = useTranslations('workStatus.conversation');
  const { shown, whole } = useShownCommand()(about);
  return (
    <div data-testid="talk-record" className={cn(STEP_CLASS, 'min-h-7 py-1')}>
      <span className="text-[color:var(--color-text-secondary)]">{t(said)}</span>
      <span title={whole} className={cn(CODE_CLASS, 'truncate text-[color:var(--color-text-tertiary)]')}>{shown}</span>
      <span className="text-[color:var(--color-text-tertiary)]">{isBackInTerminal ? t('answeredThere') : null}</span>
    </div>
  );
}

/** Its words are longer than a step's, and stay in one line. */
const PLAN_CLASS = 'min-h-7 grid-cols-[minmax(7.5rem,auto)_minmax(0,1fr)_auto] py-1';

/** A plan the person was asked about, and what became of it. It opens to the plan. */
const PlanRecord = memo(function PlanRecord({ became, about, plan, isBackInTerminal, onPress }: Omit<Extract<TalkRow, { kind: 'plan' }>, 'kind' | 'id'> & { onPress: () => void }) {
  const t = useTranslations('workStatus.conversation');
  const ofCard = useTranslations('workStatus.answerHere');
  const [isOpen, setIsOpen] = useState(false);
  const words = became === 'asked' ? t('asked') : ofCard(became);
  const shown = spelledOut(about);
  const there = isBackInTerminal ? t('answeredThere') : '';
  const parts = (
    <>
      <span className="text-[color:var(--color-text-secondary)] group-hover/row:text-[color:var(--color-text-primary)]">{words}</span>
      <span title={shown} className="truncate text-[color:var(--color-text-tertiary)]">{shown}</span>
      <span className="text-[color:var(--color-text-tertiary)]">{there}</span>
    </>
  );
  if (plan.trim() === '') return <div data-testid="talk-plan" className={cn(STEP_CLASS, PLAN_CLASS)}>{parts}</div>;
  return (
    <div data-testid="talk-plan">
      <OpenedBy isOpen={isOpen} label={[words, shown, there].filter(Boolean).join(', ')} className={PLAN_CLASS} onPress={() => { onPress(); setIsOpen(!isOpen); }}>{parts}</OpenedBy>
      {isOpen ? <div data-testid="talk-plan-text" className="my-1.5 rounded-card bg-[color:var(--color-overlay-1)] px-3.5 py-2.5"><AskedThing what={{ kind: 'plan', plan }} /></div> : null}
    </div>
  );
});

/** The time now, for the day a gap names. It moves without drawing any other row again. */
export const GapClock = createContext(0);

function Gap({ from, to }: { from: string | null; to: string | null }) {
  const missing = useMissingKeys();
  const t = useTranslations('workStatus.conversation');
  const clock = useClockTime(useContext(GapClock));
  const [start, end] = [from, to].map((moment) => (moment === null ? null : clock(Date.parse(moment))));
  const time = end ?? start;
  return (
    <p data-testid="talk-gap" className="flex items-center gap-3 py-1 text-body leading-body text-[color:var(--color-text-secondary)]">
      <span>{start && end && start !== end ? t(missing.gap, { from: start, to: end }) : time ? t(missing.gapAround, { time }) : t(missing.earlier)}</span>
      <span aria-hidden className="min-w-0 flex-1 border-t border-dashed border-[color:var(--color-border-strong)]" />
    </p>
  );
}

/** One turn as it is drawn. It is drawn again only when something in it changed. */
export const TalkGroupRows = memo(function TalkGroupRows({ of, group, isNewest, isQueued, markdown, onPress }: { of: TalkOf; group: TalkGroup; /** Nothing was said after it. */ isNewest: boolean; /** Its message waits for the agent. */ isQueued: boolean; markdown: Components; onPress: () => void }) {
  return (
    <div data-talk-group={group.id} className="flex flex-col gap-3">
      {group.rows.map((row, at) => {
        switch (row.kind) {
          case 'person': return <Fragment key={row.id}><Said text={row.text} added={row.added} isJoined={!isQueued && group.rows[at + 1]?.kind === 'steps'} />{isQueued && row.id === group.id ? <QueuedMark /> : null}</Fragment>;
          case 'words': {
            const words = <div key={row.id} data-testid="talk-words" className={cn(CHAT_MARKDOWN, CHAT_ANSWER_CLASS, 'text-pretty')}><ChatMarkdown text={spelledOutInProse(row.text)} components={markdown} /></div>;
            return row.id === group.answer ? <div key={row.id} data-answer className="group/answer relative">{words}<AnswerFoot text={row.text} isNewest={isNewest} /></div> : words;
          }
          case 'steps': return <StepRows key={row.id} isJoined={group.rows[at - 1]?.kind === 'person'} of={of} kinds={row.kinds} onPress={onPress} />;
          case 'picks': return <Picks key={row.id} picks={row.picks} />;
          case 'plan': return <PlanRecord key={row.id} became={row.became} about={row.about} plan={row.plan} isBackInTerminal={row.isBackInTerminal} onPress={onPress} />;
          case 'record': return <Record key={row.id} {...row} />;
          case 'gap': return <Gap key={row.id} from={row.from} to={row.to} />;
        }
      })}
    </div>
  );
});
