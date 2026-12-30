import { useRef } from 'react';
import { useTranslations } from 'use-intl';

import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { Button } from '@/shared/ui';
import type { ListRow, Monitor } from '@/widgets/work-monitor';

import { goesOn, useAskQuestion, useAskWhere, type OutsideAsk } from '../../ask/ask-words';
import { GoesOn, WaitCard, wholeOf } from '../../ask/WaitCard';
import { TaskAnswer, useTaskAnswer } from '../answer/TaskAnswer';
import { COMMAND_CLASS } from '../elsewhere/DoingNow';
import { StateGlyph } from '../StateGlyph';

/** Asked in a terminal: what, and the way to it where it is Atlas's own, else where to answer. */
function AnsweredThere({ ask, onAnswer }: { ask: OutsideAsk; onAnswer: (() => void) | null }) {
  const t = useTranslations('workStatus.board');
  const question = useAskQuestion()(ask);
  const where = useAskWhere()(ask);
  const line = ask.step?.step.line;
  const all = wholeOf(line?.full);
  const command = all ?? line?.words.join(' ');
  return (
    <div className="grid gap-3 p-4">
      <h3 data-testid="running-ask-question" className="flex items-center gap-2.5 text-title leading-title font-[var(--font-weight-emphasis)]"><StateGlyph glyph="waits" /><span className="min-w-0 wrap-anywhere">{question}</span></h3>
      {command ? <code data-testid="running-ask-command" className={`${COMMAND_CLASS} block whitespace-pre-wrap wrap-anywhere font-terminal text-terminal leading-body-lg [font-variant-ligatures:none]`}>{command}</code> : null}
      {line && all === null && goesOn(line) ? <GoesOn /> : null}
      {onAnswer ? <Button size="sm" variant="primary" data-testid="board-answer-there" className="justify-self-start" onClick={onAnswer}>{t('answerInTerminal')}</Button> : question === where ? null : <p data-testid="running-ask-where" className="text-body leading-body text-[color:var(--color-text-secondary)]">{where}</p>}
    </div>
  );
}

/** What an agent asks: answered here where Atlas can, else with the place to answer it. */
export function SessionAskCard({ session, monitor, onAnswer }: { session: ListRow; monitor: Monitor; onAnswer: (() => void) | null }) {
  const { ask } = session.agent;
  if (ask === null) return null;
  return <div data-testid="board-ask" className="rounded-panel bg-[color:var(--color-frame)]">{ask.kind === 'outside' ? <AnsweredThere ask={ask} onAnswer={onAnswer} /> : <WaitCard ask={ask} actions={monitor.actions} seeCommits={null} whole />}</div>;
}

export function TaskAskCard({ task, session, monitor, focusBelow, onEnter }: { task: StartedTask; session: ListRow | null; monitor: Monitor; focusBelow: () => void; onEnter: () => void }) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  const view = useTaskAnswer({ task: task.id, goesOn: session?.agent.goesOn === true, readAtMs: monitor.sessionsReadAtMs, isFileOpen: false });
  // Claude Code draws some questions only in its terminal: then its own list tells what is waited for.
  if (view.asks.length === 0 && view.shows === null) return session ? <SessionAskCard session={session} monitor={monitor} onAnswer={onEnter} /> : null;
  return <div data-testid="board-ask"><TaskAnswer view={view} isLarge terminal={null} focusBelow={focusBelow} titleRef={titleRef} /></div>;
}
