import { useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';

import { pidOfAgentKey } from '@/shared/lib/work-status/signals/running-board';
import { type AskAnswer, goesOnHereOf, type ListRow, type Monitor, type MonitorActions, PROBE } from '@/widgets/work-monitor';
import { useLastWords } from '@/widgets/work-monitor';
import type { WentOnIn } from '../../../model/work/go-on-here';
import { useAnswerSaid } from '../../ask/ask-words';
import { WaitCard } from '../../ask/WaitCard';
import { BackgroundSteps, LastSteps } from './LastSteps';
import { DoingNow, stepNowOf } from './DoingNow';
import { LastWords } from './LastWords';
import { OutsideAsk } from './OutsideAsk';
import { OutsideGuide, OutsideLight } from './OutsideGuide';
import { StateSentence } from './StateSentence';
import { SubagentLanes } from './SubagentLanes';
import { useLettersAcross } from './use-letters-across';

/** Beside a step's command: the column's own margins, its time, how long it took, and their gaps. */
const STEP_SIDES_PX = 200;

export interface ElsewhereStageProps {
  monitor: Monitor;
  session: ListRow;
  /** What it left to do and changed, before the steps it took, where there is no room beside them. */
  changed: ReactNode;
  /** That is told, here or beside. */
  hasPanel: boolean;
  /** Goes to its commits, for a request to push them. */
  onSeeCommits: () => void;
  /** The session goes on there. */
  onWentOn: (where: WentOnIn) => void;
}

/** An agent in no terminal of a task's: in one sentence what it does and whether it needs the person, then the work behind that. One in Atlas's own chat is answered here. */
export function ElsewhereStage({ monitor, session, changed, hasPanel, onSeeCommits, onWentOn }: ElsewhereStageProps) {
  const t = useTranslations('workStatus');
  const card = useTranslations('workCard');
  const [isScrolled, setIsScrolled] = useState(false);
  const [answered, setAnswered] = useState<AskAnswer | null>(null);
  const answerSaid = useAnswerSaid();
  const { box, probe, letters } = useLettersAcross<HTMLDivElement>(STEP_SIDES_PX);
  const { nowMs, activity, trail, sessions } = monitor;
  const { agent } = session;
  const own = activity.get(agent.worktreeId ?? '') ?? null;
  const commits = own?.commits?.length ?? 0;
  const { ask } = agent;
  const isAsking = session.group === 'needsYou' && ask !== null;
  // The request leaves with its answer, so what came of the press is kept here until the next one asks.
  const actions: MonitorActions = {
    ...monitor.actions,
    onAnswer: (waitKey, choice) => {
      const answer = monitor.actions.onAnswer(waitKey, choice);
      setAnswered(answer);
      return answer;
    },
  };
  const stop = monitor.actions.stops.get(agent.key);
  const names = new Map(sessions.map((each) => [each.agent.key, each.name]));
  const sharedWith = agent.sharesWith.map((key) => names.get(key) ?? key);
  const isOutside = agent.tool !== 'atlas';
  const works = agent.state === 'working' && agent.line.kind !== 'ended';
  // Rust reads them out of Claude Code's own files alone.
  const words = useLastWords(monitor.root, agent.tool === 'claudeCode' && monitor.switches.list && monitor.switches.words ? pidOfAgentKey(agent.key) : null);
  const isAtRest = !works && !isAsking;
  const asked = isAsking && ask.kind === 'outside' ? (ask.step?.step ?? null) : null;
  const above = isAsking ? asked : stepNowOf(agent, nowMs);
  const isUnread = own !== null && (own.uncommitted === null || (own.commits === null && !own.onBase));
  // Work that is already in the base branch, or committed to it, has no panel, and was a change all the same.
  const place = monitor.worktrees.find(({ id }) => id === agent.worktreeId);
  const isCommittedSince = (place?.lastCommitAt ?? 0) * 1000 >= (agent.startedAtMs ?? Infinity);
  const hadWork = own !== null && (isCommittedSince || (own.onBase ? own.unpushed !== 0 : (own.commits ?? []).length > 0 || place?.standing === 'merged'));
  const files = own === null || hasPanel ? null : isUnread ? t('computer.verdict.unread') : hadWork ? null : t('startWork.pane.none');
  return (
    <div className="motion-swap-in relative flex min-h-0 min-w-0 flex-1 flex-col rounded-[inherit] motion-reduce:[animation:none]">
      {isOutside && works ? <OutsideLight /> : null}
      <section aria-label={session.name} data-testid="work-elsewhere-stage" data-state={agent.state} data-group={session.group} onScroll={(event) => setIsScrolled(event.currentTarget.scrollTop > 0)} className="relative min-h-0 flex-1 overflow-y-auto">
        <div ref={box} data-testid="monitor-opened" className="relative mx-auto grid max-w-172 grid-cols-[minmax(0,1fr)] gap-8 px-6 pb-8 pt-12">
          <span ref={probe} aria-hidden className="pointer-events-none invisible absolute left-0 top-0 whitespace-pre font-terminal text-code">{PROBE}</span>
          {isOutside ? <OutsideGuide terminal={agent.terminal} stands={agent.line.kind === 'ended' ? 'ended' : works ? 'works' : 'rests'} goesOnHere={isAsking ? null : goesOnHereOf(agent, monitor.worktrees, monitor.switches.list)} project={monitor.root} onWentOn={onWentOn} /> : null}
          {isAsking ? (
            <div data-testid="work-elsewhere-ask" className={cn('motion-swap-in -mx-4 rounded-card bg-[color:var(--terminal-ground)] motion-reduce:[animation:none]', ask.kind === 'outside' ? 'px-4 pb-5 pt-5' : 'px-1 pt-3')}>
              {ask.kind === 'outside' ? <OutsideAsk ask={ask} nowMs={nowMs} /> : (
                <WaitCard
                  ask={ask}
                  actions={actions}
                  whole
                  seeCommits={commits > 0 ? <Button size="sm" variant="ghost" data-testid="monitor-see-commits" onClick={onSeeCommits}>{t('row.seeCommits', { count: commits })}</Button> : null}
                />
              )}
            </div>
          ) : (
            <StateSentence agent={agent} nowMs={nowMs} showsAnswer={words?.answer != null} aside={stop ? <Button size="sm" variant="outline" data-testid="monitor-stop" className="flex-none" onClick={stop}>{card('stop')}</Button> : null} />
          )}
          {!isAsking && answered ? <p role="status" data-testid="work-answered" className="motion-swap-in text-body leading-body text-[color:var(--color-text-secondary)] motion-reduce:[animation:none]">{answerSaid(answered)}</p> : null}
          {words ? <LastWords words={words} isAtRest={isAtRest} terminal={agent.terminal} /> : null}
          {isAsking ? null : <DoingNow agent={agent} nowMs={nowMs} letters={letters} />}
          <SubagentLanes subagents={agent.allSubagents} nowMs={nowMs} />
          {changed}
          <LastSteps key={trail.status} row={session} trail={trail} nowMs={nowMs} isScrolled={isScrolled} isAsking={isAsking} above={above} letters={letters} />
          <BackgroundSteps steps={agent.background.map(({ step }) => step)} letters={letters} />
          {files !== null || sharedWith.length > 0 ? (
            <div className="grid gap-1 text-body leading-body text-[color:var(--color-text-secondary)]">
              {files ? <p>{files}</p> : null}
              {sharedWith.length > 0 ? <p>{t('row.shares', { who: sharedWith.join(', ') })}</p> : null}
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}
