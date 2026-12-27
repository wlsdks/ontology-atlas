import { useEffect, useId, useRef, useState } from 'react';

import type { PendingPermission } from '@/features/agent-talk';
import { NO_DRAFT, ownIn, picking, picksOf, writingOwn, type Draft } from '@/shared/lib/agent-chat/choice-draft';
import { spelledOut } from '@/shared/lib/agent-chat/spelled-out';
import { firstPress } from '@/shared/lib/first-press';
import { Button, Checkbox, Textarea } from '@/shared/ui';
import { RadioDot } from '@/shared/ui/fields/radio-row';

import type { ChatT } from '../chat-panel-props';

/** Atlas takes no longer answer. */
const MOST_LETTERS = 20_000;
const ROW = 'flex gap-2.5 rounded-chip px-2.5 py-1.5 data-on:bg-[color:var(--color-overlay-2)]';

/** Claude Code's own question with its options. Nothing is picked on arrival, and nothing here allows a tool. */
export function ChoiceCard({ t, pending }: { t: ChatT; pending: PendingPermission }) {
  const [draft, setDraft] = useState<Draft>(NO_DRAFT);
  const id = useId();
  const titleRef = useRef<HTMLParagraphElement>(null);
  const [cameWhileWriting] = useState(() => document.activeElement instanceof HTMLTextAreaElement && document.activeElement.value !== '');
  useEffect(() => {
    if (!cameWhileWriting) titleRef.current?.focus({ preventScroll: true });
  }, [cameWhileWriting]);
  const { questions = [] } = pending.request;
  const picked = picksOf(questions, draft);
  const change = (next: Partial<Draft>) => setDraft((now) => ({ ...now, ...next }));
  return (
    <section
      role="alertdialog"
      aria-labelledby={`${id}-title`}
      data-testid="talk-choice-card"
      className="ai-row-swap flex max-h-full min-h-0 flex-col gap-3 rounded-panel border border-[color:var(--color-border-soft)] bg-[color:var(--color-elevated)] p-[var(--card-pad)] shadow-[var(--shadow-elevation-2)]"
    >
      <p id={`${id}-title`} ref={titleRef} tabIndex={-1} data-waits-for-person="" className="shrink-0 text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)] outline-hidden">
        {questions.length > 1 ? t('talk.choice.titleMany', { count: questions.length }) : t('talk.choice.title')}
      </p>
      <div className="atlas-scroll-quiet -mx-1 grid min-h-0 shrink gap-4 overflow-y-auto px-1">
        {questions.map(({ text, takesSeveral, options }, at) => {
          const own = draft.own[at] ?? '';
          const isOwn = ownIn(draft, at, takesSeveral) !== '';
          return (
            // eslint-disable-next-line no-restricted-syntax -- native radios of one name carry the arrow keys
            <fieldset key={at} role={takesSeveral ? 'group' : 'radiogroup'} className="min-w-0">
              <legend className="pb-1 text-body leading-body break-keep wrap-anywhere text-[color:var(--color-text-primary)]">
                {spelledOut(text)}
                {takesSeveral ? <span className="pl-2 text-label text-[color:var(--color-text-tertiary)]">{t('talk.choice.several')}</span> : null}
              </legend>
              <div className="grid gap-0.5">
                {options.map(({ label, description }, option) => {
                  const isPicked = draft.picks[at]?.includes(option) ?? false;
                  const pick = () => change(picking(draft, at, option, takesSeveral));
                  return (
                    <label key={option} data-testid="talk-choice-option" data-on={isPicked || undefined} className={`${ROW} min-h-8 items-start cursor-pointer transition-colors hover:bg-[color:var(--color-overlay-1)] has-focus-visible:ring-2 has-focus-visible:ring-inset has-focus-visible:ring-[color:var(--color-indigo-focus-ring)]`}>
                      <span className="grid h-5 w-4 flex-none place-items-center">
                        {takesSeveral ? <Checkbox className="min-h-0" aria-label={spelledOut(label)} checked={isPicked} onChange={pick} /> : <span className="relative"><input type="radio" name={`${id}-${at}`} className="absolute inset-0 size-4 cursor-pointer opacity-0" checked={isPicked} onChange={pick} /><RadioDot checked={isPicked} /></span>}
                      </span>
                      <span className="grid min-w-0 gap-0.5 break-keep wrap-anywhere">
                        <span className="text-body leading-body text-[color:var(--color-text-primary)]">{spelledOut(label)}</span>
                        {description ? <span className="text-label leading-label text-[color:var(--color-text-secondary)]">{spelledOut(description)}</span> : null}
                      </span>
                    </label>
                  );
                })}
                <div data-on={isOwn || undefined} className={`${ROW} min-h-8 items-center`}>
                  <span aria-hidden className="grid h-5 w-4 flex-none place-items-center">{takesSeveral ? <Checkbox className="min-h-0" tabIndex={-1} aria-label={t('talk.choice.own')} checked={isOwn} readOnly /> : <RadioDot checked={isOwn} />}</span>
                  <Textarea size="md" rows={1} autoGrow maxRows={3} maxLength={MOST_LETTERS} data-testid="talk-choice-own" aria-label={t('talk.choice.ownField')} placeholder={t('talk.choice.own')} value={own} onChange={(event) => change(writingOwn(draft, at, event.target.value, takesSeveral))} className="min-w-0 flex-1" />
                </div>
              </div>
            </fieldset>
          );
        })}
      </div>
      <div className="grid shrink-0 grid-cols-2 gap-2">
        <Button variant="outline" className="w-full" data-testid="talk-choice-skip" onClick={firstPress(() => pending.resolve(null))}>{t('talk.choice.skip')}</Button>
        <Button variant="primary" className="w-full" data-testid="talk-choice-send" disabled={picked === null} onClick={firstPress(() => picked && pending.choose?.(picked))}>{t('talk.choice.send')}</Button>
      </div>
    </section>
  );
}
