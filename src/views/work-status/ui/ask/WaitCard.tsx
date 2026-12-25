import { useEffect, useRef, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { RunningAsk } from '@/shared/lib/work-status/signals/running-board';
import type { StepLine } from '@/shared/lib/work-status/tauri-work-status';
import { Button } from '@/shared/ui';

import type { MonitorActions } from '../../model/monitor-view';
import { askTarget, goesOn, isQuestionKnown, useAnswerSaid, useAskQuestion, useAskWhere, type AtlasAsk, type OutsideAsk } from './ask-words';
import { FolderPath, homeShort } from './FolderPath';
import { useAnswerGuard } from './use-answer-guard';
import { useHidesPart } from './use-hides-part';

/** A command takes at most two lines, broken after a space or a slash, so no argument is split unseen. */
const COMMAND_CLASS = 'mt-1.5 max-h-10 min-h-5 overflow-hidden font-mono [font-variant-ligatures:none] text-body leading-body text-[color:var(--color-text-primary)]';
const BUTTON_CLASS = 'rounded-card font-[var(--font-weight-emphasis)]';

function Breakable({ text }: { text: string }) {
  return text.split(/(?<=[ /])/).map((part, index) => (
    <span key={index}>
      <span className="whitespace-nowrap">{part.trimEnd()}</span>
      {part.endsWith(' ') ? ' ' : <wbr />}
    </span>
  ));
}

/** What an outside agent waits to run, and whether that is all of it. */
function AskedStep({ ask, className }: { ask: OutsideAsk; className: string }) {
  const line = ask.step?.step.line ?? null;
  const shown = line?.words.join(' ');
  return shown ? <AskedCommand line={line!} shown={shown} className={className} /> : null;
}

/** Drawn only with its text, as the box is measured once it stands. */
function AskedCommand({ line, shown, className }: { line: StepLine; shown: string; className: string }) {
  const [ref, hidesPart] = useHidesPart<HTMLElement>();
  return (
    <>
      <code ref={ref} data-testid="running-ask-command" className={className} title={line.full ?? shown}><Breakable text={shown} /></code>
      {hidesPart || goesOn(line) ? <GoesOn /> : null}
    </>
  );
}

/** Said under a command that is not all there: what follows `&&` can be what matters. */
function GoesOn() {
  const t = useTranslations('workStatus.ask');
  return <p data-testid="running-ask-goes-on" className="mt-1 text-label leading-label text-[color:var(--color-status-warning)]">{t('commandGoesOn')}</p>;
}

/** Where a request is answered that this page has no button for, and the folder it is about. */
function AnswerWhere({ where, folder, narrow }: { where: string | null; folder: string | null; narrow: boolean }) {
  return (
    <div data-testid="running-ask-where" className="mt-1.5 grid text-body leading-body text-[color:var(--color-text-secondary)]">
      {where ? <p className="truncate">{where}</p> : null}
      {/* A narrow list has no room for its last two folders in one line, so all of it stands on several. */}
      {folder && narrow ? <p className="break-all font-mono">{homeShort(folder)}</p> : null}
      {folder && !narrow ? <FolderPath path={folder} className="text-[color:var(--color-text-tertiary)]" /> : null}
    </div>
  );
}

function AtlasAnswer({ ask, question, actions, narrow, seeCommits }: { ask: AtlasAsk; question: string; actions: MonitorActions; narrow: boolean; seeCommits: ReactNode }) {
  const t = useTranslations('workStatus.ask');
  const card = useTranslations('acpChat.permission');
  const answerSaid = useAnswerSaid();
  const deny = useRef<HTMLButtonElement>(null);
  const { claimFocus } = actions;
  const answer = actions.answers.get(ask.waitKey) ?? null;
  // A command shows only as Rust reduced it (masked, cut between whole arguments); never as sent.
  const shown = ask.line?.words.join(' ') ?? askTarget(ask) ?? '';
  const push = ask.question.kind === 'push' ? ask.question : null;
  const consequence = push && ask.notCommitted !== null ? t('pushConsequence', { commits: push.count, files: ask.notCommitted }) : null;

  const [commandRef, hidesPart] = useHidesPart<HTMLElement>();
  const unanswered = ask.choices.length > 0 && (answer === null || answer.response === 'failed');
  // Allow approves only what the card shows whole; what it cannot fit is answered there.
  const canAnswer = unanswered && !hidesPart;
  const answeredThere = !canAnswer && (answer === null || answer.response === 'failed');
  const { ref, press, restart } = useAnswerGuard(JSON.stringify([ask.waitKey, question, shown, consequence]));
  useEffect(() => {
    if (!canAnswer || !claimFocus(ask.waitKey)) return;
    restart();
    deny.current?.focus({ preventScroll: true });
  }, [ask.waitKey, canAnswer, claimFocus, restart]);

  return (
    <>
      <code ref={commandRef} data-testid="running-ask-command" className={`block ${COMMAND_CLASS}`} title={ask.line?.full ?? shown}>
        <Breakable text={shown} />
      </code>
      {hidesPart || goesOn(ask.line) ? <GoesOn /> : null}
      {consequence ? <p data-testid="running-ask-consequence" className="mt-1.5 truncate text-body leading-body text-[color:var(--color-text-secondary)]">{consequence}</p> : null}
      {answeredThere && !ask.openThere ? <AnswerWhere where={t('openFolder')} folder={ask.folder} narrow={narrow} /> : null}
      <div ref={ref} className="mt-3.5 flex h-8 items-center gap-2 text-body leading-body empty:hidden">
        {canAnswer ? (
          <>
            <Button size="sm" variant="primary" data-testid="running-ask-allow" className={BUTTON_CLASS} {...press(() => actions.onAnswer(ask.waitKey, 'allow_once'))}>
              {card('allowOnce')}
            </Button>
            <Button ref={deny} size="sm" variant="ghost" data-testid="running-ask-deny" className={`${BUTTON_CLASS} bg-[color:var(--color-overlay-3)]`} {...press(() => actions.onAnswer(ask.waitKey, 'reject_once'))}>
              {card('reject')}
            </Button>
          </>
        ) : answeredThere && ask.openThere ? (
          <>
            <Button size="sm" variant="ghost" data-testid="running-ask-open-there" className={`flex-none ${BUTTON_CLASS} bg-[color:var(--color-overlay-3)]`} onClick={() => actions.onOpenThere(ask.waitKey)}>
              {t('openThere')}
            </Button>
            {ask.question.kind === 'card' ? <span className="min-w-0 truncate text-[color:var(--color-text-secondary)]">{t('reviewThere')}</span> : null}
          </>
        ) : null}
        {answer ? (
          <span role="status" className={`min-w-0 truncate ${answer.response === 'failed' ? 'text-[color:var(--color-status-warning)]' : 'text-[color:var(--color-text-secondary)]'}`} title={answerSaid(answer)}>
            {answerSaid(answer)}
          </span>
        ) : push ? seeCommits : null}
      </div>
    </>
  );
}

/** An agent whose terminal this screen holds: its command, and the way to that terminal. Nothing is sent to it. */
function TerminalAnswer({ ask, onAnswerThere, seeCommits }: { ask: OutsideAsk; onAnswerThere: () => void; seeCommits: ReactNode }) {
  const t = useTranslations('workStatus.startWork');
  return (
    <>
      <AskedStep ask={ask} className="mt-1.5 line-clamp-6 min-h-5 font-mono [font-variant-ligatures:none] text-body leading-body text-[color:var(--color-text-primary)]" />
      <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1">
        <Button size="sm" variant="primary" data-testid="running-ask-answer-there" className={BUTTON_CLASS} onClick={onAnswerThere}>
          {t('answer')}
        </Button>
        {seeCommits}
      </div>
    </>
  );
}

/** An agent started outside Atlas: its command, and where to answer it. No button, and nothing is sent to it. */
function OutsideAnswer({ ask, question, narrow }: { ask: OutsideAsk; question: string; narrow: boolean }) {
  const where = useAskWhere()(ask);
  return (
    <>
      <AskedStep ask={ask} className={`line-clamp-2 ${COMMAND_CLASS}`} />
      <AnswerWhere where={question === where ? null : where} folder={ask.folder} narrow={narrow} />
    </>
  );
}

export interface WaitCardProps {
  ask: RunningAsk;
  actions: MonitorActions;
  seeCommits: ReactNode;
  /** The list is narrow, so the question is set at the size of a row's name. */
  narrow?: boolean;
  /** Goes to the agent's own terminal, for an agent whose terminal this screen holds. */
  onAnswerThere?: () => void;
}

/** A request in full: its question, the command as written, what a yes does, and the two answers. */
export function WaitCard({ ask, actions, seeCommits, narrow = false, onAnswerThere }: WaitCardProps) {
  const question = useAskQuestion()(ask);
  // Where the question is not known, its words would only repeat what the button does.
  const isKnown = !onAnswerThere || ask.kind === 'atlas' || isQuestionKnown(ask);
  return (
    <div className={cn('pb-4.5 pl-3', isKnown && 'pt-2.5', narrow ? 'pr-1.5' : 'pr-3')}>
      {isKnown ? <p data-testid="running-ask-question" className={cn('font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]', narrow ? 'line-clamp-4 text-body-lg leading-body-lg' : 'line-clamp-2 text-title leading-title tracking-title')} title={question}>{question}</p> : null}
      {ask.kind === 'atlas' ? (
        <AtlasAnswer narrow={narrow} ask={ask} question={question} actions={actions} seeCommits={seeCommits} />
      ) : onAnswerThere ? (
        <TerminalAnswer ask={ask} onAnswerThere={onAnswerThere} seeCommits={seeCommits} />
      ) : (
        <OutsideAnswer ask={ask} question={question} narrow={narrow} />
      )}
    </div>
  );
}
