import { useEffect, useRef } from 'react';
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

const QUESTION_CLASS = 'absolute inset-x-0 truncate text-display leading-display tracking-display font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]';
const LINE_CLASS = 'absolute inset-x-0 flex min-w-0 items-center gap-4 text-body leading-body';
const MONO_CLASS = 'whitespace-nowrap font-mono text-body leading-body';
/** A waiting row's parts, from its top: the question, the command, the answer. */
const QUESTION_TOP = 40;
const COMMAND_TOP = 72;
const ANSWER_TOP = 104;
/** The answer's words sit on the buttons' text line. */
const ANSWER_TEXT_TOP = 108;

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

/** An Atlas conversation's request: answered here with its own two options, or opened there. */
function AtlasAskBlock({ ask, actions }: { ask: AtlasAsk; actions: AskActions }) {
  const t = useTranslations('workStatus.ask');
  const card = useTranslations('acpChat.permission');
  const question = useAtlasQuestion(ask);
  const deny = useRef<HTMLButtonElement>(null);
  const { claimFocus } = actions;
  const answer = actions.answers.get(ask.waitKey) ?? null;
  const canAnswer = ask.choices.length > 0 && (answer === null || answer.response === 'failed');
  useEffect(() => {
    if (canAnswer && claimFocus(ask.waitKey)) deny.current?.focus({ preventScroll: true });
  }, [ask.waitKey, canAnswer, claimFocus]);
  const what = ask.command ?? ask.path ?? (ask.question.kind === 'card' ? ask.question.target : null);
  const said = answer === null
    ? null
    : answer.response === 'answeredThere'
      ? t('answeredThere')
      : answer.response === 'failed'
        ? card('answered.failed')
        : card(answer.choice === 'allow_once' ? 'answered.allow' : 'answered.reject');
  return (
    <>
      <p className={QUESTION_CLASS} style={{ top: QUESTION_TOP }}>{question}</p>
      <div className="absolute inset-x-0 flex h-5 min-w-0 items-center" style={{ top: COMMAND_TOP }}>
        {ask.line ? (
          <StepWords step={{ step: { tool: '', line: ask.line, startedAtMs: ask.sinceMs, endedAtMs: null, failed: false }, kind: ask.line.kind, running: true }} ink="primary" />
        ) : what ? (
          <code className={`${MONO_CLASS} truncate text-[color:var(--color-text-primary)]`}>{what}</code>
        ) : null}
      </div>
      {canAnswer || ask.openThere ? (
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
          {ask.openThere ? (
            <>
              <Button size="sm" variant="ghost" data-testid="running-ask-open-there" className="h-7 flex-none bg-[color:var(--color-overlay-2)]" onClick={() => actions.onOpenThere(ask.waitKey)}>
                {t('openThere')}
              </Button>
              <span className="truncate text-[color:var(--color-text-tertiary)]">{t('reviewThere')}</span>
            </>
          ) : null}
          <AnswerWords said={said} failed={answer?.response === 'failed'} notCommitted={ask.notCommitted} />
        </div>
      ) : (
        <div className={LINE_CLASS} style={{ top: ANSWER_TEXT_TOP }}>
          <AnswerWords said={said} failed={false} notCommitted={null} />
        </div>
      )}
    </>
  );
}

/** What the last press did, else what a yes does: only from facts read about that worktree. */
function AnswerWords({ said, failed, notCommitted }: { said: string | null; failed: boolean; notCommitted: number | null }) {
  const t = useTranslations('workStatus.ask');
  if (said) return <span role="status" className={failed ? 'truncate text-[color:var(--color-status-warning)]' : 'truncate text-[color:var(--color-text-secondary)]'}>{said}</span>;
  if (notCommitted === null) return null;
  return <span data-testid="running-ask-consequence" className="truncate text-[color:var(--color-text-secondary)]">{t('notPushed', { count: notCommitted })}</span>;
}

/**
 * An agent started outside Atlas: its own question, else the card's title for what it waits on,
 * then its command, and where to answer it with the folder. No button.
 */
function OutsideAskBlock({ ask }: { ask: OutsideAsk }) {
  const t = useTranslations('workStatus');
  const card = useTranslations('acpChat.permission');
  const tool = t(`tool.${ask.tool}`);
  const question = ask.question
    ?? (ask.push ? t('ask.push', ask.push) : ask.step?.step.line.full != null ? card('commandTitle') : ask.waitsFor === 'approval' ? card('unknownTarget') : null);
  return (
    <>
      {question ? <p className={QUESTION_CLASS} style={{ top: QUESTION_TOP }}>{question}</p> : null}
      <div className="absolute inset-x-0 flex h-5 min-w-0 items-center" style={{ top: COMMAND_TOP }}>
        {ask.step ? <StepWords step={ask.step} ink="primary" /> : null}
      </div>
      <p data-testid="running-ask-where" className={`${LINE_CLASS} text-[color:var(--color-text-primary)]`} style={{ top: ANSWER_TEXT_TOP }}>
        <span className="flex-none">{ask.terminal ? t('ask.answerIn', { tool, terminal: t(`terminal.${ask.terminal}`) }) : t('ask.answerWhere', { tool })}</span>
        <FolderPath path={ask.folder} className="text-[color:var(--color-text-secondary)]" />
      </p>
    </>
  );
}

/** A waiting row's question, command and answer, in the text column. */
export function AskBlock({ agent, actions }: { agent: RunningAgent; actions: AskActions }) {
  const { ask } = agent;
  if (!ask) return null;
  return ask.kind === 'atlas' ? <AtlasAskBlock ask={ask} actions={actions} /> : <OutsideAskBlock ask={ask} />;
}
