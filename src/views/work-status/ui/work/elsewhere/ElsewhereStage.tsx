import { useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { Button } from '@/shared/ui';

import type { AskAnswer, Monitor, MonitorActions } from '../../../model/monitor-view';
import { useAnswerSaid } from '../../ask/ask-words';
import { WaitCard } from '../../ask/WaitCard';
import { BranchName } from '../../BranchName';
import type { ListRow } from '../../sessions/list-layout';
import { StateWord, WaitWord } from '../../sessions/StateWord';
import { BackgroundSteps, LastSteps } from './LastSteps';
import { DoingNow, Subagents, stepNowOf } from './DoingNow';
import { hasChanges } from './has-changes';
import { useLettersAcross } from './use-letters-across';
import { PROBE } from '../../sessions/use-code-advance';

/** Before and after a step's command: its time, how long it took, and their gaps. */
const STEP_SIDES_PX = 144;

export interface ElsewhereStageProps {
  monitor: Monitor;
  session: ListRow;
  /** What it changed, before the steps it took, where there is no room beside them. */
  changed: ReactNode;
  /** Goes to its commits, for a request to push them. */
  onSeeCommits: () => void;
}

/** An agent in no terminal of a task's: what it does now or asks, and what it did before. One in Atlas's own chat is answered here. */
export function ElsewhereStage({ monitor, session, changed, onSeeCommits }: ElsewhereStageProps) {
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
  const branch = <BranchName branch={agent.branch ?? agent.folder?.split('/').at(-1) ?? ''} className="font-terminal text-code leading-code text-[color:var(--color-text-secondary)]" />;
  const names = new Map(sessions.map((each) => [each.agent.key, each.name]));
  const sharedWith = agent.sharesWith.map((key) => names.get(key) ?? key);
  const about = [
    t(`tool.${agent.tool}`),
    agent.model,
    agent.contextTokens !== null ? t('side.context', { tokens: agent.contextTokens }) : null,
    agent.pid !== null ? `pid ${agent.pid}` : null,
    own !== null && !hasChanges(own) ? t(own.uncommitted === null ? 'computer.verdict.unread' : 'startWork.pane.none') : null,
  ].filter((each) => each !== null);
  return (
    <section aria-label={session.name} data-testid="work-elsewhere-stage" data-state={agent.state} data-group={session.group} onScroll={(event) => setIsScrolled(event.currentTarget.scrollTop > 0)} className="motion-swap-in min-h-0 min-w-0 flex-1 overflow-y-auto bg-[color:var(--color-canvas)] motion-reduce:[animation:none]">
      <div className="px-5 py-6">
        <div ref={box} data-testid="monitor-opened" className="relative max-w-220">
          <span ref={probe} aria-hidden className="pointer-events-none invisible absolute left-0 top-0 whitespace-pre font-terminal text-code">{PROBE}</span>
          {isAsking ? (
            <div data-testid="work-elsewhere-ask" className="motion-swap-in rounded-panel bg-[color:var(--color-amber-source-a12)] px-1 pt-3 shadow-[inset_0_0_0_1px_var(--color-amber-source-a42)] motion-reduce:[animation:none]">
              <div className="flex min-w-0 items-center gap-4 px-3"><WaitWord sinceMs={ask.sinceMs} nowMs={nowMs} />{branch}</div>
              <WaitCard
                ask={ask}
                actions={actions}
                whole
                seeCommits={commits > 0 ? <Button size="sm" variant="ghost" data-testid="monitor-see-commits" onClick={onSeeCommits}>{t('row.seeCommits', { count: commits })}</Button> : null}
              />
            </div>
          ) : (
            <>
              <div className="flex min-h-7 min-w-0 items-center gap-4">
                {/* Without its colour in the views of this computer: nothing here is told apart by it. */}
                <StateWord row={{ ...session, hue: null }} nowMs={nowMs} />
                {branch}
                {stop ? <Button size="sm" variant="outline" data-testid="monitor-stop" className="ml-auto flex-none" onClick={stop}>{card('stop')}</Button> : null}
              </div>
              {answered ? <p role="status" data-testid="work-answered" className="motion-swap-in pt-1.5 text-body leading-body text-[color:var(--color-text-secondary)] motion-reduce:[animation:none]">{answerSaid(answered)}</p> : null}
              <DoingNow agent={agent} nowMs={nowMs} />
            </>
          )}
          <Subagents subagents={agent.allSubagents} nowMs={nowMs} letters={letters} />
          {changed}
          <LastSteps key={trail.status} row={session} trail={trail} nowMs={nowMs} isScrolled={isScrolled} above={isAsking ? null : stepNowOf(agent, nowMs)} letters={letters} />
          <BackgroundSteps steps={agent.background.map(({ step }) => step)} letters={letters} />
          <p className="flex flex-wrap gap-x-4 pt-6 text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">{about.map((each) => <span key={each}>{each}</span>)}</p>
          {sharedWith.length > 0 ? <p className="pt-1 text-label leading-label text-[color:var(--color-text-tertiary)]">{t('row.shares', { who: sharedWith.join(', ') })}</p> : null}
        </div>
      </div>
    </section>
  );
}
