import type { KeyboardEvent, RefObject } from 'react';
import { useTranslations } from 'use-intl';

import type { GivenAnswer, TaskAsk } from '@/shared/contract/task-asks';
import { cn } from '@/shared/lib/cn';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { Button, Textarea } from '@/shared/ui';
import { answeredIn, type Draft } from '@/shared/lib/agent-chat/choice-draft';

import { choiceOf } from '../../../model/work/task-asks';
import type { AnswerGuard } from '@/widgets/work-monitor';
import { FIELD, MOST_LETTERS } from './Questions';

const SAID = 'text-body leading-body text-[color:var(--color-status-warning)]';
const WAITS = 'text-[color:var(--color-text-tertiary)]';

export interface DecideProps {
  ask: TaskAsk;
  /** What the file holds that would be overwritten is still read: only a refusal needs no look at it. */
  isReading: boolean;
  /** Allowing may lose something for good, so neither button leads. */
  isGrave: boolean;
  draft: Draft;
  /** Which answer is on its way; the others take no press meanwhile. */
  sending: GivenAnswer['kind'] | null;
  /** The file was changed after the person saw what goes, so their Allow did not go out. */
  hasChanged: boolean;
  /** The last press did not go through, or nobody can tell whether it did. */
  trouble: 'failed' | 'unknown' | null;
  guard: AnswerGuard;
  /** The person pressed Allow with words in the field, which only a refusal can carry. */
  saysWordsWait: boolean;
  onWordsWait: () => void;
  onDraft: (change: Partial<Draft>) => void;
  onAnswer: (answer: GivenAnswer) => void;
}

/** The answers to one request. Each is one press, and none has a key of its own. */
export function Decide({ ask, isReading, isGrave, draft, sending, hasChanged, trouble, guard: { ref, press }, saysWordsWait, onWordsWait, onDraft, onAnswer }: DecideProps) {
  const t = useTranslations('workStatus.answerHere');
  const p = useTranslations('agentTalk.permission');
  const box = ref as RefObject<HTMLDivElement>;
  // Under the buttons, so that they stay where the next press goes.
  const said = trouble ? <p role="alert" data-testid="work-ask-failed" className={SAID}>{t(trouble)}</p> : hasChanged ? <p role="alert" data-testid="work-ask-changed" className={SAID}>{t('changedMeanwhile')}</p> : null;
  if (ask.what.kind === 'choice') {
    const count = ask.what.questions.length;
    const answer = choiceOf(ask, draft);
    return (
      <div className="grid gap-1.5">
      <div ref={box} className="flex min-h-8 items-center gap-3">
        <Button size="sm" variant="primary" waiting={answer === null} className={answer === null ? WAITS : undefined} busy={sending !== null} busyLabel={t('sending')} data-testid="work-ask-send" {...press(() => answer && onAnswer(answer))}>{t('send', { count })}</Button>
        {count > 1 ? <span className="text-body leading-body tabular-nums text-[color:var(--color-text-tertiary)]">{t('answered', { done: answeredIn(draft, count), count })}</span> : null}
      </div>
      {said}
      </div>
    );
  }
  const isPlan = ask.what.kind === 'plan';
  const reason = draft.reason;
  const hasWords = reason.trim() !== '';
  const refuse = () => onAnswer({ kind: 'refuse', reason: reason.trim() });
  const refusal = press(refuse);
  const onKeyDown = (event: KeyboardEvent) => {
    // Enter that ends a syllable is not for the field.
    if (event.key !== 'Enter' || event.shiftKey || isImeComposing(event)) return;
    event.preventDefault();
    if (!hasWords || event.repeat || sending !== null) return;
    refusal.onKeyDown(event);
    refusal.onClick();
  };
  const field = t(isPlan ? 'planReason' : 'reason');
  return (
    <div className="grid gap-1.5">
      <div ref={box} className="flex flex-wrap items-start gap-2">
        <Button size="sm" variant={isGrave ? 'fill' : 'primary'} waiting={hasWords || isReading} className={hasWords || isReading ? WAITS : undefined} disabled={sending === 'refuse'} busy={sending === 'allow-once'} busyLabel={t('sending')} data-testid="work-ask-allow" {...press(() => (hasWords ? onWordsWait() : !isReading && onAnswer({ kind: 'allow-once' })))}>{isPlan ? t('planGo') : p('allowOnce')}</Button>
        <Button size="sm" variant="fill" disabled={sending === 'allow-once'} busy={sending === 'refuse'} busyLabel={t('sending')} data-testid="work-ask-deny" {...refusal}>{hasWords ? t(isPlan ? 'planKeepSend' : 'denySend') : isPlan ? t('planKeep') : p('reject')}</Button>
        <Textarea size="md" rows={1} autoGrow maxRows={3} maxLength={MOST_LETTERS} readOnly={sending !== null} data-testid="work-ask-reason" aria-label={field} placeholder={field} value={reason} onChange={(event) => onDraft({ reason: event.target.value })} onKeyDown={onKeyDown} className={cn(FIELD, 'min-w-52 max-w-none flex-1')} />
      </div>
      {saysWordsWait && hasWords ? <p role="status" data-testid="work-ask-words-wait" className={SAID}>{t(isPlan ? 'planWordsWait' : 'wordsWait')}</p> : null}
      {said}
    </div>
  );
}
