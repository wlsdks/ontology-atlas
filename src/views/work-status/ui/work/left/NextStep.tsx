import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { GitBranch } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { needsTerminal, talkBoxes, useNoticeWords } from '@/features/talk-box';
import { cn } from '@/shared/lib/cn';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { Button } from '@/shared/ui';
import { agentTerminalOf, hasEnded, useAnswerGuard } from '@/widgets/work-monitor';

import type { AgentStanding } from '@/shared/contract/task-asks';
import { createAskedSteps, isUnderWay, stepOf, type NotAsked } from '../../../model/work/asked-steps';
import { isLeft, type LeftTree } from '../../../model/work/left-to-do';
import { StateGlyph } from '../StateGlyph';
import { LEFT_CLASS, LEFT_ICON, plainWords, Words } from './LeftToDo';

/** This page's one list of what was asked, by task. */
const askedSteps = createAskedSteps(Date.now);

/** Tells every asked step of the turns that ended, also of a task that is not on show. */
export function sawStandings(standings: Readonly<Record<string, AgentStanding>>): void {
  for (const { task, turnEndedAt } of Object.values(standings)) if (turnEndedAt !== null) askedSteps.sawTurnEnd(task, Date.parse(turnEndedAt));
}

const WIDE = 'h-9 w-full rounded-card';

export interface NextStepProps {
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
  nowMs: number;
}

/** What is left to do in the worktree of a task, and the press that has its agent do it. A merge changes what others work on, so it asks once more. */
export function NextStep({ task, tree, base, isAtRest, isAsked, isElsewhere, onContinue, nowMs }: NextStepProps) {
  const t = useTranslations('workStatus.left');
  const wordsOfNotice = useNoticeWords();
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

  if (isBusy && asked.is === 'sent') {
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
  const cannotSend = isElsewhere || (ended && !task.canContinue);
  const words = plainWords(t, step, tree, base);
  const send = async (): Promise<NotAsked | null> => {
    if (ended) return (await onContinue(words)) === null ? 'not-opened' : null;
    // Another box's message: what the person has half written for this agent stays.
    const became = await talkBoxes.post(task.id, { terminal: agent.id, id: crypto.randomUUID(), text: words, limit: 'follows' });
    switch (became.kind) {
      case 'refused': return { is: 'refused', what: 'send', code: became.code };
      case 'unknown': return 'not-told';
      case 'typed-only': case 'not-entered': return 'in-terminal';
      case 'needs-new-start': return 'not-opened';
      default: return null;
    }
  };
  const ask = () => {
    setConfirms(null);
    void askedSteps.ask(task.id, step, at!, send);
  };
  if (confirms !== null) {
    const files = tree.read.committedCount;
    return (
      <Card ref={card} is={left.is} icon={<LEFT_ICON.beyond aria-hidden size={16} />} title={t('merge.asks', { base })} says={<><CommitsLeft tree={tree} />{t('merge.goesIn', { commits: left.count, files: files ?? 0, of: files === null ? 'commits' : 'both' })}<br />{t('merge.shared', { base })}</>}>
        <div ref={buttons} className="grid grid-cols-2 gap-1.5">
          <Button variant="fill" size="sm" className={WIDE} data-testid="work-left-cancel" onClick={() => setConfirms(null)}>{t('merge.cancel')}</Button>
          <Button variant="primary" size="sm" className={WIDE} data-testid="work-left-confirm" {...press(ask)}>{t('merge.go')}</Button>
        </div>
      </Card>
    );
  }
  const trouble = cameBack ? t(`again.${step}`, { base }) : failed === null ? null : failed === 'not-opened' ? t('failed.notOpened') : failed === 'in-terminal' ? t('failed.inTerminal') : failed === 'not-told' ? t('failed.notTold') : wordsOfNotice(failed);
  const saysWords = cannotSend || (failed !== null && typeof failed === 'object' && needsTerminal(failed));
  return (
    <Card ref={card} is={left.is} icon={<Icon aria-hidden size={16} />} title={t(`says.${left.is}`, { count: left.count, base })} says={cannotSend ? t('tell') : <CommitsLeft tree={tree} />}>
      {trouble ? <p role="alert" data-testid="work-left-failed" className="-mt-1.5 pb-3 pl-9 pr-2.5 text-body leading-body break-keep text-[color:var(--color-status-warning)]">{trouble}</p> : null}
      {saysWords ? <div className={cn('-mt-1.5 pl-9 pr-2.5', cannotSend ? 'pb-2.5' : 'pb-3')}><Words step={step} tree={tree} base={base} /></div> : null}
      {cannotSend ? null : (
        <div ref={buttons}><Button variant={step === 'merge' || cameBack ? 'fill' : 'primary'} size="sm" className={WIDE} busy={isSending} busyLabel={t('sending')} data-testid="work-left-do" {...press(() => (step === 'merge' ? setConfirms(at) : ask()))}>{cameBack ? t('again.ask', { step: t(`step.${step}`, { base }) }) : t(ended ? `continue.${step}` : `step.${step}`, { base })}</Button></div>
      )}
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

function Card({ ref, is, icon, title, says, status = false, children = null }: { ref?: React.Ref<HTMLElement>; is?: string; icon: ReactNode; title: string; says?: ReactNode; status?: boolean; children?: ReactNode }) {
  return (
    <section ref={ref} aria-label={title} data-testid={status ? 'work-left-sent' : 'work-left'} data-left={is} role={status ? 'status' : undefined} className={cn('flex-none p-1.5', LEFT_CLASS)}>
      <div className="flex gap-2.5 px-2.5 pb-3 pt-2.5">
        <span className="grid h-6 w-4 flex-none place-items-center text-[color:var(--color-text-secondary)]">{icon}</span>
        <div className="min-w-0 flex-1">
          <h3 className="text-title leading-title font-[var(--font-weight-emphasis)] tabular-nums text-[color:var(--color-text-primary)]">{title}</h3>
          {says ? <div className="pt-0.5 text-body leading-body tabular-nums break-keep text-[color:var(--color-text-secondary)]">{says}</div> : null}
        </div>
      </div>
      {children}
    </section>
  );
}
