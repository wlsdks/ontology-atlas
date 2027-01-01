import { useId } from 'react';
import { useTranslations } from 'use-intl';

import { spelledOut } from '@/shared/lib/agent-chat/spelled-out';
import type { AskedQuestion } from '@/shared/contract/task-asks';
import { cn } from '@/shared/lib/cn';
import { Checkbox, Textarea } from '@/shared/ui';
import { RadioDot } from '@/shared/ui/fields/radio-row';
import { ownIn, picking, writingOwn, type Draft } from '@/shared/lib/agent-chat/choice-draft';


const ROW = 'grid grid-cols-[1rem_minmax(0,12.5rem)_minmax(0,1fr)] items-start gap-x-2.5 rounded-chip px-2.5 data-on:bg-[color:var(--color-overlay-2)]';
export const FIELD = 'min-w-0 max-w-(--measure-note-column) [&_textarea]:bg-[color:var(--color-canvas)]';

/** Atlas takes no longer answer. */
export const MOST_LETTERS = 20_000;

/** Each question of a choice with its options and a line for the person's own answer. Nothing is picked on arrival. */
export function Questions({ questions, draft, isSending, onChange }: { questions: readonly AskedQuestion[]; draft: Draft; isSending: boolean; onChange: (change: Partial<Draft>) => void }) {
  const t = useTranslations('workStatus.answerHere');
  const id = useId();
  return (
    <div className="grid gap-5">
      {questions.map(({ text, takesSeveral, options }, at) => {
        const own = draft.own[at] ?? '';
        const isOwn = ownIn(draft, at, takesSeveral) !== '';
        const ownId = `${id}-${at}-own`;
        return (
          // eslint-disable-next-line no-restricted-syntax -- native radios of one name carry the arrow keys
          <fieldset key={text} disabled={isSending} role={takesSeveral ? 'group' : 'radiogroup'} data-testid="work-ask-question" className="min-w-0">
            <legend className="max-w-(--measure-stage-column) pb-1.5 text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] break-keep wrap-anywhere text-[color:var(--color-text-primary)]">
              {spelledOut(text)}
              {takesSeveral ? <span className="pl-2 text-body font-normal text-[color:var(--color-text-tertiary)]">{t('several')}</span> : null}
            </legend>
            <div className="-mx-2.5 grid gap-0.5">
              {options.map(({ label, description }, option) => {
                const isPicked = draft.picks[at]?.includes(option) ?? false;
                const pick = () => onChange(picking(draft, at, option, takesSeveral));
                return (
                  <label key={option} data-testid="work-ask-option" data-on={isPicked || undefined} className={`${ROW} min-h-8 cursor-pointer py-1.5 transition-colors hover:bg-[color:var(--color-overlay-1)] has-focus-visible:ring-2 has-focus-visible:ring-inset has-focus-visible:ring-[color:var(--color-indigo-focus-ring)]`}>
                    <span className="grid h-5 place-items-center">
                      {takesSeveral ? <Checkbox className="min-h-0" aria-label={spelledOut(label)} checked={isPicked} onChange={pick} /> : <span className="relative"><input type="radio" name={`${id}-${at}`} className="absolute inset-0 size-4 cursor-pointer opacity-0" checked={isPicked} onChange={pick} /><RadioDot checked={isPicked} /></span>}
                    </span>
                    <span className="text-body leading-body font-[var(--font-weight-emphasis)] break-keep wrap-anywhere text-[color:var(--color-text-primary)]">{spelledOut(label)}</span>
                    <span className="max-w-(--measure-note-column) text-body leading-body break-keep wrap-anywhere text-[color:var(--color-text-secondary)]">{spelledOut(description)}</span>
                  </label>
                );
              })}
              <div data-on={isOwn || undefined} data-testid="work-ask-own-row" className={`${ROW} min-h-8 transition-colors hover:bg-[color:var(--color-overlay-1)]`}>
                <label htmlFor={ownId} aria-hidden className="grid h-8 cursor-pointer place-items-center">{takesSeveral ? <Checkbox className="min-h-0" tabIndex={-1} aria-label={t('own')} checked={isOwn} readOnly /> : <RadioDot checked={isOwn} />}</label>
                <label htmlFor={ownId} aria-hidden className="cursor-pointer py-1.5 text-body leading-body text-[color:var(--color-text-secondary)]">{t('own')}</label>
                <Textarea id={ownId} size="md" rows={1} autoGrow maxRows={3} maxLength={MOST_LETTERS} data-testid="work-ask-own" aria-label={t('ownField')} placeholder={t('ownField')} value={own} onChange={(event) => onChange(writingOwn(draft, at, event.target.value, takesSeveral))} onFocus={() => own.trim() !== '' && !isOwn && onChange(writingOwn(draft, at, own, takesSeveral))} className={cn(FIELD, own !== '' && !isOwn && '[&_textarea]:text-[color:var(--color-text-tertiary)]')} />
              </div>
            </div>
          </fieldset>
        );
      })}
    </div>
  );
}
