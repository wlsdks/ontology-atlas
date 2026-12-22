import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import type { ChatWaitResponse } from '@/features/agent-attention';
import type { RunningAgent, RunningAsk, RunningChoice } from '@/shared/lib/work-status/signals/running-board';
import { Button } from '@/shared/ui';

import { FolderPath } from '../list/FolderPath';
import { StepWords } from '../list/StepWords';

/** What a press on a waiting row did, kept until its request leaves the board. */
export interface AskAnswer {
  choice: RunningChoice;
  response: ChatWaitResponse;
}

export interface AskActions {
  answers: ReadonlyMap<string, AskAnswer>;
  onAnswer: (waitKey: string, choice: RunningChoice) => void;
  onOpenThere: (waitKey: string) => void;
  /** Whether this request may take focus: only the first time it appears, with focus on nothing. */
  claimFocus: (waitKey: string) => boolean;
}

const HEAD_CLASS = 'absolute inset-x-0 flex min-w-0 items-baseline gap-4';
const QUESTION_CLASS = 'min-w-0 truncate text-title leading-title tracking-title font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]';
const LINE_CLASS = 'absolute inset-x-0 flex min-w-0 items-center gap-4 text-body leading-body';
/** The command's line: body type, so its words fill the 20 px line the row measures for a hidden part. */
const COMMAND_CLASS = 'absolute inset-x-0 flex h-5 min-w-0 items-center text-body leading-body';
const MONO_CLASS = 'whitespace-nowrap font-mono text-body leading-body';
/** A waiting row's parts, from its top: the question with the name, the command, the answer. */
const QUESTION_TOP = 16;
const COMMAND_TOP = 44;
const ANSWER_TOP = 72;
/** The answer's words sit on the buttons' text line. */
const ANSWER_TEXT_TOP = 76;

/** The question, then the agent's name after it: the question and its buttons say the state. */
function Head({ question, name }: { question: string; name: ReactNode }) {
  return (
    <div className={HEAD_CLASS} style={{ top: QUESTION_TOP }}>
      <p data-testid="running-ask-question" className={QUESTION_CLASS}>{question}</p>
      {name}
    </div>
  );
}

type AtlasAsk = Extract<RunningAsk, { kind: 'atlas' }>;
type OutsideAsk = Extract<RunningAsk, { kind: 'outside' }>;

/** The question in the card's own words; a plain push asks how many commits go where. */
function useAtlasQuestion(ask: AtlasAsk): string {
  const t = useTranslations('workStatus.ask');
  const card = useTranslations('acpChat.permission');
  const { question } = ask;
  if (question.kind === 'push') return t('push', { count: question.count, remote: question.remote });
  if (question.kind === 'command') return card('commandTitle');
  if (question.kind === 'outsideAccess') return card('title');
  if (question.action === 'execute') return card('commandTitle');
  if (question.action === 'read') return card('title');
  if (question.action === 'edit' || question.action === 'delete') return card('consentTitle');
  return card('unknownTarget');
}

/**
 * Whether the line drawn in `ref` hides part of what Allow would approve: a word wrapped onto the
 * hidden second line, or a path cut by its ellipsis. Measured again when its size or text changes.
 */
function useHidesPart<T extends HTMLElement>(shownKey: unknown) {
  const ref = useRef<T>(null);
  const [hides, setHides] = useState(false);
  useLayoutEffect(() => {
    const shown = ref.current?.firstElementChild;
    if (!(shown instanceof HTMLElement)) {
      setHides(false);
      return;
    }
    const measure = () => setHides(shown.scrollHeight > shown.clientHeight + 1 || shown.scrollWidth > shown.clientWidth + 1);
    measure();
    const resized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    resized?.observe(shown);
    const rewritten = new MutationObserver(measure);
    rewritten.observe(shown, { childList: true, subtree: true, characterData: true });
    return () => {
      resized?.disconnect();
      rewritten.disconnect();
    };
  }, [shownKey]);
  return [ref, hides] as const;
}

/** An Atlas conversation's request: answered here with its own two options, or opened there. */
function AtlasAskBlock({ ask, actions, name }: { ask: AtlasAsk; actions: AskActions; name: ReactNode }) {
  const t = useTranslations('workStatus.ask');
  const card = useTranslations('acpChat.permission');
  const question = useAtlasQuestion(ask);
  const deny = useRef<HTMLButtonElement>(null);
  const { claimFocus } = actions;
  const answer = actions.answers.get(ask.waitKey) ?? null;
  // A command shows only as Rust reduced it (masked, cut between whole arguments); never as sent.
  const what = ask.path ?? (ask.question.kind === 'card' ? ask.question.target : null);
  const [lineRef, hidesPart] = useHidesPart<HTMLDivElement>(ask.line ?? what);
  const unanswered = ask.choices.length > 0 && (answer === null || answer.response === 'failed');
  // Allow approves only what the row shows whole; a line the row cannot fit is answered there.
  const canAnswer = unanswered && !hidesPart;
  const openThere = ask.openThere || (unanswered && hidesPart);
  useEffect(() => {
    if (canAnswer && claimFocus(ask.waitKey)) deny.current?.focus({ preventScroll: true });
  }, [ask.waitKey, canAnswer, claimFocus]);
  const said = answer === null
    ? null
    : answer.response === 'answeredThere'
      ? t('answeredThere')
      : answer.response === 'failed'
        ? card('answered.failed')
        : card(answer.choice === 'allow_once' ? 'answered.allow' : 'answered.reject');
  return (
    <>
      <Head question={question} name={name} />
      <div ref={lineRef} className={COMMAND_CLASS} style={{ top: COMMAND_TOP }}>
        {ask.line ? (
          <StepWords step={{ step: { tool: '', line: ask.line, startedAtMs: ask.sinceMs, endedAtMs: null, failed: false }, kind: ask.line.kind, running: true }} ink="primary" />
        ) : what ? (
          <code className={`${MONO_CLASS} truncate text-[color:var(--color-text-primary)]`}>{what}</code>
        ) : null}
      </div>
      {canAnswer || openThere ? (
        <div className={LINE_CLASS} style={{ top: ANSWER_TOP }}>
          {canAnswer ? (
            <span className="flex flex-none items-center gap-2">
              <Button size="sm" variant="primary" data-testid="running-ask-allow" className="h-7 bg-[color:var(--color-text-primary)] hover:bg-[color:var(--color-text-secondary)]" onClick={() => actions.onAnswer(ask.waitKey, 'allow_once')}>
                {card('allowOnce')}
              </Button>
              <Button ref={deny} size="sm" variant="ghost" data-testid="running-ask-deny" className="h-7 bg-[color:var(--color-overlay-2)]" onClick={() => actions.onAnswer(ask.waitKey, 'reject_once')}>
                {card('reject')}
              </Button>
            </span>
          ) : null}
          {openThere ? (
            <>
              <Button size="sm" variant="ghost" data-testid="running-ask-open-there" className="h-7 flex-none bg-[color:var(--color-overlay-2)]" onClick={() => actions.onOpenThere(ask.waitKey)}>
                {t('openThere')}
              </Button>
              <span className="truncate text-[color:var(--color-text-tertiary)]">{t('reviewThere')}</span>
            </>
          ) : null}
          <AnswerWords said={said} failed={answer?.response === 'failed'} commits={ask.question.kind === 'push' ? ask.question.count : null} notCommitted={ask.notCommitted} />
        </div>
      ) : (
        <div className={LINE_CLASS} style={{ top: ANSWER_TEXT_TOP }}>
          <AnswerWords said={said} failed={false} commits={null} notCommitted={null} />
        </div>
      )}
    </>
  );
}

/** What the last press did, else what a yes does: only from facts read about that worktree. */
function AnswerWords({ said, failed, commits, notCommitted }: { said: string | null; failed: boolean; commits: number | null; notCommitted: number | null }) {
  const t = useTranslations('workStatus.ask');
  if (said) return <span role="status" className={failed ? 'truncate text-[color:var(--color-status-warning)]' : 'truncate text-[color:var(--color-text-secondary)]'}>{said}</span>;
  if (commits === null || notCommitted === null) return null;
  return <span data-testid="running-ask-consequence" className="truncate text-[color:var(--color-text-secondary)]">{t('pushConsequence', { commits, files: notCommitted })}</span>;
}

/**
 * An agent started outside Atlas: its own question, else the card's title for what it waits on,
 * then its command, and where to answer it with the folder. No button. With no question known,
 * where to answer leads the row: a state phrase would ask nothing.
 */
function OutsideAskBlock({ ask, name }: { ask: OutsideAsk; name: ReactNode }) {
  const t = useTranslations('workStatus');
  const card = useTranslations('acpChat.permission');
  const tool = t(`tool.${ask.tool}`);
  const question = ask.question
    ?? (ask.push ? t('ask.push', ask.push) : ask.step?.step.line.full != null ? card('commandTitle') : ask.waitsFor === 'approval' ? card('unknownTarget') : null);
  const where = ask.terminal ? t('ask.answerIn', { tool, terminal: t(`terminal.${ask.terminal}`) }) : t('ask.answerWhere', { tool });
  return (
    <>
      <Head question={question ?? where} name={name} />
      <div className={COMMAND_CLASS} style={{ top: COMMAND_TOP }}>
        {ask.step ? <StepWords step={ask.step} ink="primary" /> : null}
      </div>
      <p data-testid="running-ask-where" className={`${LINE_CLASS} text-[color:var(--color-text-primary)]`} style={{ top: ANSWER_TEXT_TOP }}>
        {question ? <span className="flex-none">{where}</span> : null}
        <FolderPath path={ask.folder} className="text-[color:var(--color-text-secondary)]" />
      </p>
    </>
  );
}

/** A waiting row's question with the agent's name, its command and its answer, in the text column. */
export function AskBlock({ agent, actions, name }: { agent: RunningAgent; actions: AskActions; name: ReactNode }) {
  const { ask } = agent;
  if (!ask) return null;
  return ask.kind === 'atlas' ? <AtlasAskBlock ask={ask} actions={actions} name={name} /> : <OutsideAskBlock ask={ask} name={name} />;
}
