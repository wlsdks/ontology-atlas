import { useEffect, useRef, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import type { RunningAsk } from '@/shared/lib/work-status/signals/running-board';
import type { StepLine } from '@/shared/lib/work-status/tauri-work-status';
import { Button } from '@/shared/ui';

import type { MonitorActions } from '@/widgets/work-monitor';
import { askTarget, goesOn, useAnswerSaid, useAskQuestion, useAskWhere, type AtlasAsk, type OutsideAsk } from './ask-words';
import { FolderPath } from './FolderPath';
import { useAnswerGuard } from '@/widgets/work-monitor';
import { useHidesPart } from './use-hides-part';

/** A command takes at most two lines, broken after a space or a slash, so no argument is split unseen. */
const COMMAND_CLASS = 'mt-1.5 max-h-10 min-h-5 overflow-hidden font-mono [font-variant-ligatures:none] text-body leading-body text-[color:var(--color-text-primary)]';
/** Every line of it, where a command has a pane of its own. */
const WHOLE_COMMAND_CLASS = 'mt-1.5 min-h-5 whitespace-pre-wrap [overflow-wrap:anywhere] font-mono [font-variant-ligatures:none] text-body leading-body text-[color:var(--color-text-primary)]';
/** Rust cuts a command here, so one this long may have more to it. */
const CUT_AT = 4096;
const BUTTON_CLASS = 'rounded-card font-[var(--font-weight-emphasis)]';

/** The command as written, when all of it is known. */
export const wholeOf = (full: string | null | undefined): string | null => (full && [...full].length < CUT_AT ? full : null);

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
export function GoesOn() {
  const t = useTranslations('workStatus.ask');
  return <p data-testid="running-ask-goes-on" className="mt-1 text-label leading-label text-[color:var(--color-status-warning)]">{t('commandGoesOn')}</p>;
}

/** Where a request is answered that this page has no button for, and the folder it is about. */
function AnswerWhere({ where, folder }: { where: string | null; folder: string | null }) {
  return (
    <div data-testid="running-ask-where" className="mt-1.5 grid text-body leading-body text-[color:var(--color-text-secondary)]">
      {where ? <p className="truncate">{where}</p> : null}
      {folder ? <FolderPath path={folder} className="text-[color:var(--color-text-tertiary)]" /> : null}
    </div>
  );
}

function AtlasAnswer({ ask, question, actions, seeCommits, whole }: { ask: AtlasAsk; question: string; actions: MonitorActions; seeCommits: ReactNode; whole: boolean }) {
  const t = useTranslations('workStatus.ask');
  const card = useTranslations('agentTalk.permission');
  const answerSaid = useAnswerSaid();
  const deny = useRef<HTMLButtonElement>(null);
  const { claimFocus } = actions;
  const answer = actions.answers.get(ask.waitKey) ?? null;
  // A command shows only as Rust reduced it (masked, cut between whole arguments); never as sent.
  const all = whole ? wholeOf(ask.line?.full) : null;
  const shown = all ?? ask.line?.words.join(' ') ?? askTarget(ask) ?? '';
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
      <code ref={commandRef} data-testid="running-ask-command" className={`block ${all ? WHOLE_COMMAND_CLASS : COMMAND_CLASS}`} title={ask.line?.full ?? shown}>
        {all ?? <Breakable text={shown} />}
      </code>
      {hidesPart || (all === null && goesOn(ask.line)) ? <GoesOn /> : null}
      {consequence ? <p data-testid="running-ask-consequence" className="mt-1.5 truncate text-body leading-body text-[color:var(--color-text-secondary)]">{consequence}</p> : null}
      {answeredThere && !ask.openThere ? <AnswerWhere where={t('openFolder')} folder={ask.folder} /> : null}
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

/** An agent started outside Atlas: its command, and where to answer it. No button, and nothing is sent to it. */
function OutsideAnswer({ ask, question, whole }: { ask: OutsideAsk; question: string; whole: boolean }) {
  const where = useAskWhere()(ask);
  const all = whole ? wholeOf(ask.step?.step.line.full) : null;
  return (
    <>
      {all ? <code data-testid="running-ask-command" className={`block ${WHOLE_COMMAND_CLASS}`} title={all}>{all}</code> : <AskedStep ask={ask} className={`line-clamp-2 ${COMMAND_CLASS}`} />}
      <AnswerWhere where={question === where ? null : where} folder={ask.folder} />
    </>
  );
}

export interface WaitCardProps {
  ask: RunningAsk;
  actions: MonitorActions;
  seeCommits: ReactNode;
  /** The command takes every line it needs; else two, and a longer one is answered in its conversation. */
  whole?: boolean;
}

/** A request in full: its question, the command as written, what a yes does, and the two answers. */
export function WaitCard({ ask, actions, seeCommits, whole = false }: WaitCardProps) {
  const question = useAskQuestion()(ask);
  return (
    <div className="px-3 pb-4.5 pt-2.5">
      <p data-testid="running-ask-question" className="line-clamp-2 text-title leading-title tracking-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]" title={question}>{question}</p>
      {ask.kind === 'atlas' ? (
        <AtlasAnswer ask={ask} question={question} actions={actions} seeCommits={seeCommits} whole={whole} />
      ) : (
        <OutsideAnswer ask={ask} question={question} whole={whole} />
      )}
    </div>
  );
}
