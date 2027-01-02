import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { GitBranch } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { needsTerminal } from '@/features/talk-box';
import { cn } from '@/shared/lib/cn';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { Button } from '@/shared/ui';
import { agentTerminalOf, hasEnded, StateGlyph, useAnswerGuard } from '@/widgets/work-monitor';

import type { AgentStanding } from '@/shared/contract/task-asks';
import { createAskedSteps, isUnderWay, stepOf } from '../../../model/work/asked-steps';
import { isLeft, type LeftTree } from '../../../model/work/left-to-do';
import { LEFT_ICON, plainWords, Words } from './LeftToDo';
import { sendToAgent, useTroubleWords } from './send-to-agent';
import { sentNotes } from './use-notes-send';
import { BESIDE, Card, Row, WIDE } from './StepFrames';

/** This page's one list of what was asked, by task. */
const askedSteps = createAskedSteps(Date.now);

/** Tells every asked step, and the notes that were sent, of the turns that ended, also of a task that is not on show. */
export function sawStandings(standings: Readonly<Record<string, AgentStanding>>): void {
  for (const { task, turnEndedAt } of Object.values(standings)) {
    if (turnEndedAt !== null) for (const asked of [askedSteps, sentNotes]) asked.sawTurnEnd(task, Date.parse(turnEndedAt));
  }
}

export interface NextStepProps {
  /** The card of the result pane, or while that is folded a row by the message box or under the terminal. */
  form?: 'card' | 'row';
  task: StartedTask;
  tree: LeftTree | null;
  /** The base branch's name. */
  base: string;
  isAtRest: boolean;
  /** A question of its agent waits for the person. */
  isAsked: boolean;
  /** Its agent runs in no terminal of Atlas, so nothing can be sent to it. */
  isElsewhere: boolean;
  /** Goes on with the ended conversation, with these words. `null` where nothing was opened. */
  onContinue: (words: string) => Promise<string | null>;
  /** Nothing else of the task comes first, as its changes are read. */
  isNext: boolean;
  nowMs: number;
}

/** What is left to do in the worktree of a task, and the press that has its agent do it. A merge changes what others work on, so it asks once more. */
export function NextStep({ form = 'card', task, tree, base, isAtRest, isAsked, isElsewhere, onContinue, isNext, nowMs }: NextStepProps) {
  const t = useTranslations('workStatus.left');
  const troubleWords = useTroubleWords(task.program);
  const asked = useSyncExternalStore(askedSteps.subscribe, askedSteps.read)[task.id];
  const [confirms, setConfirms] = useState<string | null>(null);
  const card = useRef<HTMLElement>(null);
  const drawnFor = useRef(confirms);
  const isBusy = asked !== undefined && isUnderWay(asked, { isAtRest, readAtMs: tree?.read.readAtMs ?? 0, nowMs });
  const step = tree && isLeft(tree) && isAtRest ? stepOf(tree.left) : null;
  const at = tree && step ? `${step} ${tree.left.is} ${'count' in tree.left ? tree.left.count : ''}` : null;
  const { ref: buttons, press } = useAnswerGuard(`${confirms !== null} ${at} ${base} ${tree?.read.committedCount}`);
  const isDone = asked !== undefined && asked.is !== 'sending' && (asked.is === 'sent' ? !isBusy : asked.left !== at);
  useEffect(() => {
    if (isDone) askedSteps.settle(task.id, at);
  }, [isDone, task.id, at]);
  // The question is about what was left as it was asked.
  if (confirms !== null && confirms !== at) setConfirms(null);
  useEffect(() => {
    if (drawnFor.current === confirms) return;
    drawnFor.current = confirms;
    // The pressed button gave way to others: the keyboard stays in the card.
    if (document.activeElement === document.body) card.current?.querySelector('button')?.focus({ preventScroll: true });
  }, [confirms]);

  const isRow = form === 'row';
  if (isBusy && asked.is === 'sent') {
    // The conversation or the terminal over the row tells that it works.
    if (isRow) return null;
    if (asked.turnEndedAtMs !== null) return <Card icon={<GitBranch aria-hidden size={16} />} title={t('says.checking')} status />;
    return <Card icon={<StateGlyph glyph={isAsked ? 'waits' : 'works'} />} title={t(`sent.${asked.step}`)} says={t(isAsked ? 'sent.asks' : 'sent.then')} status />;
  }
  // Continue would send the message of the start with it, and so begin all of that.
  if (!tree || !step || !('count' in tree.left) || task.holdsMessage) return null;
  const { left } = tree;
  const Icon = LEFT_ICON[left.is];
  const agent = agentTerminalOf(task);
  const ended = agent === null || hasEnded(task);
  const isSending = asked?.is === 'sending';
  const cameBack = asked?.is === 'came-back' && asked.left === at;
  const failed = asked?.is === 'not-asked' && asked.step === step ? asked.why : null;
  // Of another agent it is not known when its line takes words, so nothing is typed into it.
  const cannotSend = isElsewhere || (ended ? !task.canContinue : task.otherAgent !== null);
  const words = plainWords(t, step, tree, base);
  const ask = () => {
    setConfirms(null);
    void askedSteps.ask(task.id, step, at!, () => sendToAgent(task, words, onContinue));
  };
  const Frame = isRow ? Row : Card;
  const size = isRow ? BESIDE : WIDE;
  if (confirms !== null) {
    const files = tree.read.committedCount;
    return (
      <Frame ref={card} is={left.is} icon={<LEFT_ICON.beyond aria-hidden size={16} />} title={t('merge.asks', { base })} says={<>{isRow ? null : <CommitsLeft tree={tree} />}{t('merge.goesIn', { commits: left.count, files: files ?? 0, of: files === null ? 'commits' : 'both' })}{isRow ? '. ' : <br />}{t('merge.shared', { base })}</>}>
        <div ref={buttons} className={isRow ? 'flex flex-none gap-1.5' : 'grid grid-cols-2 gap-1.5'}>
          <Button variant="fill" size="sm" className={size} data-testid="work-left-cancel" onClick={() => setConfirms(null)}>{t('merge.cancel')}</Button>
          <Button variant="primary" size="sm" className={size} data-testid="work-left-confirm" {...press(ask)}>{t('merge.go')}</Button>
        </div>
      </Frame>
    );
  }
  const trouble = cameBack ? t(`again.${step}`, { base }) : failed === null ? null : troubleWords(failed);
  const saysWords = cannotSend || (failed !== null && typeof failed === 'object' && needsTerminal(failed));
  const title = t(`says.${left.is}`, { count: left.count, base });
  const doIt = cannotSend ? null : (
    <div ref={buttons} className={isRow ? BESIDE : undefined}><Button variant={isNext && !cameBack ? 'primary' : 'fill'} size="sm" className={size} busy={isSending} busyLabel={t('sending')} data-testid="work-left-do" {...press(() => (step === 'merge' ? setConfirms(at) : ask()))}>{cameBack ? t('again.ask', { step: t(`step.${step}`, { base }) }) : t(ended ? `continue.${step}` : `step.${step}`, { base })}</Button></div>
  );
  if (isRow) return <Row ref={card} is={left.is} icon={<Icon aria-hidden size={16} />} title={title} trouble={trouble}>{doIt}</Row>;
  return (
    <Card ref={card} is={left.is} icon={<Icon aria-hidden size={16} />} title={title} says={cannotSend ? t('tell') : <CommitsLeft tree={tree} />} trouble={trouble}>
      {saysWords ? <div className={cn('-mt-1.5 pl-9 pr-2.5', cannotSend ? 'pb-2.5' : 'pb-3')}><Words step={step} tree={tree} base={base} /></div> : null}
      {doIt}
    </Card>
  );
}

/** Which commits are meant, by the words of the newest. */
function CommitsLeft({ tree: { left, read } }: { tree: LeftTree }) {
  const t = useTranslations('workStatus.left');
  const subject = read.commits?.[0]?.subject;
  if (left.is === 'uncommitted' || !('count' in left) || !subject) return null;
  return (
    <span data-testid="work-left-commits" title={subject} className="flex min-w-0 gap-1.5">
      <span className="truncate">{subject}</span>
      {left.count > 1 ? <span className="flex-none">{t('others', { count: left.count - 1 })}</span> : null}
    </span>
  );
}
