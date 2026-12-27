import { useId, useState, type KeyboardEvent } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { useRovingRadioGroup } from '@/shared/lib/keyboard/use-roving-radio-group';
import { closeKeepingUnsavedText, useUnsavedText } from '@/shared/lib/navigation/unsaved-text';
import { basisChoices, SENTENCE_COUNTER_FROM, SENTENCE_MAX_CHARS, sentenceLength } from '@/shared/lib/organization/hand-statement';
import { todayStamp } from '@/shared/lib/organization/today-stamp';
import { useKnownFailure } from '@/shared/lib/organization/use-known-failure';
import { Button, Dialog, DialogFooter, Textarea } from '@/shared/ui';
import { Input } from '@/shared/ui/fields/input';
import { RadioDot, radioRowClass } from '@/shared/ui/fields/radio-row';
import { FailureDetails } from '@/shared/ui/status/failure-details';

import {
  endingMissing,
  PROMISE_OUTCOMES,
  type EndingDraft,
  type EndingField,
  type EndingRefusal,
  type OpenPromise,
  type PromiseChange,
  type PromiseOutcome,
} from '../model/promise-ending';
import { useClosePromise } from '../model/use-close-promise';
import { HowYouKnowFields, type HandRole } from './HowYouKnowFields';
import { MissingAnswerLine } from './MissingAnswerLine';

/**
 * How a promise ended, stated by hand: done or dropped (neither chosen beforehand), how the person
 * knows, the day they heard or saw it, and one sentence. A refusal keeps the form open with what
 * was typed. `onRecorded` runs once it is written and the page has read again.
 */
export function ClosePromiseDialog({ promise, roles, rootPath, onChanged, onRecorded, onClose }: {
  promise: OpenPromise;
  /** The folder's roles, the people it can have been heard from. */
  roles: readonly HandRole[];
  rootPath: string;
  /** Reads the page again, after the write and after its Undo. */
  onChanged: (change: PromiseChange) => Promise<unknown>;
  onRecorded: () => void;
  onClose: () => void;
}) {
  const t = useTranslations('organization');
  const tForm = useTranslations('settings.projectForm.actions');
  const tFailure = useTranslations('agentTalk.trouble');
  const format = useFormatter();
  const knownFailure = useKnownFailure();
  const closePromise = useClosePromise(rootPath, onChanged);
  const titleId = useId();
  const [today] = useState(todayStamp);
  const choices = basisChoices(roles.length);
  const [draft, setDraft] = useState<EndingDraft>(() => ({
    outcome: null,
    basis: choices.length === 1 ? choices[0] : null,
    by: null,
    when: today,
    sentence: '',
  }));
  const [isSaving, setIsSaving] = useState(false);
  const [refusal, setRefusal] = useState<EndingRefusal | null>(null);
  const change = (next: Partial<EndingDraft>, field: EndingField | 'outcome') => {
    setDraft((current) => ({ ...current, ...next }));
    if (refusal?.field === field) setRefusal(null);
  };
  useUnsavedText(draft.sentence.trim() !== '');
  const close = () => closeKeepingUnsavedText(onClose);
  const outcomes = useRovingRadioGroup<PromiseOutcome | null>({
    value: draft.outcome,
    values: PROMISE_OUTCOMES,
    onChange: (outcome) => change({ outcome }, 'outcome'),
  });
  const missing = endingMissing(draft, today);
  const isBlocked = missing !== null || refusal?.isAlreadyClosed === true;
  const length = sentenceLength(draft.sentence);

  const save = async () => {
    if (isBlocked || isSaving || draft.outcome === null || draft.basis === null) return;
    setIsSaving(true);
    setRefusal(null);
    try {
      const refused = await closePromise(promise, {
        outcome: draft.outcome,
        basis: draft.basis,
        by: draft.basis === 'said' ? draft.by : null,
        when: draft.when,
        sentence: draft.sentence.trim(),
      });
      if (refused) setRefusal(refused);
      else onRecorded();
    } finally {
      setIsSaving(false);
    }
  };
  const saveOnEnter = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || isImeComposing(event)) return;
    event.preventDefault();
    void save();
  };

  const refusalAt = (field: EndingField) => {
    if (refusal?.field !== field) return undefined;
    const date = refusal.recordedOn ? format.dateTime(new Date(`${refusal.recordedOn}T00:00:00`), { month: 'long', day: 'numeric', ...(refusal.recordedOn.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }) }) : '';
    return <span data-testid="close-promise-refusal" data-field={field}>{t(refusal.key as 'promise.refusal.newerState', { date })}</span>;
  };
  const fieldAlert = (field: EndingField) => {
    const text = refusalAt(field);
    return text ? <div role="alert" className="text-label leading-label text-[color:var(--color-danger-text)]">{text}</div> : null;
  };
  const generalReason = knownFailure(refusal?.code);

  return (
    <Dialog open onClose={close} size="md" labelledBy={titleId} testId="close-promise-dialog" initialFocus="first">
      <div className="flex flex-col gap-5">
        <h2 id={titleId} className="break-words text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
          {t('promise.title', { title: promise.title })}
        </h2>

        <div {...outcomes.groupProps} aria-labelledby={titleId} className="grid auto-cols-fr grid-flow-col gap-1.5">
          {PROMISE_OUTCOMES.map((outcome, index) => (
            <button key={outcome} type="button" {...outcomes.itemProps(index)} data-testid={`close-promise-${outcome}`} className={radioRowClass(draft.outcome === outcome, 'px-3 py-2')}>
              <span className="min-w-0 flex-1 text-body leading-body">{t(`promise.${outcome}`)}</span>
              <RadioDot checked={draft.outcome === outcome} />
            </button>
          ))}
        </div>

        <HowYouKnowFields
          roles={roles}
          basis={draft.basis}
          by={draft.by}
          onBasis={(basis) => change({ basis }, 'basis')}
          onBy={(by) => change({ by }, 'by')}
          basisAlert={fieldAlert('basis')}
          byAlert={fieldAlert('by')}
          testId="close-promise"
        />

        <div className="grid grid-cols-2 gap-1.5">
          <Input
            type="date"
            label={t('promise.when')}
            value={draft.when}
            max={today}
            onChange={(event) => change({ when: event.target.value }, 'when')}
            error={refusalAt('when')}
            data-testid="close-promise-when"
            className="w-full"
          />
        </div>

        <Textarea
          label={t(draft.basis === 'seen' ? 'map.hand.sentencePlaceholderSeen' : 'map.hand.sentencePlaceholder')}
          rows={2}
          autoGrow
          maxRows={4}
          value={draft.sentence}
          // One sentence on one line: a line break is never typed, Enter records.
          onChange={(event) => change({ sentence: event.target.value.replace(/[\r\n]+/gu, ' ') }, 'sentence')}
          onKeyDown={saveOnEnter}
          hint={(
            <span className="flex items-start justify-between gap-3">
              <span>{t('promise.sentenceHelp')}</span>
              {length >= SENTENCE_COUNTER_FROM ? (
                <span className={cn('shrink-0 tabular-nums', length > SENTENCE_MAX_CHARS && 'text-[color:var(--color-danger-text)]')}>
                  {t('map.hand.sentenceCount', { count: length, max: SENTENCE_MAX_CHARS })}
                </span>
              ) : null}
            </span>
          )}
          error={refusalAt('sentence')}
          data-testid="close-promise-sentence"
          className="w-full"
        />

        {refusal?.field === 'general' ? (
          <div className="flex min-w-0 flex-col gap-1">
            {fieldAlert('general')}
            {generalReason ? <p className="text-label leading-label text-[color:var(--color-danger-text)]">{generalReason}</p> : null}
            {refusal.code ? <FailureDetails label={tFailure('details')} raw={refusal.code} /> : null}
          </div>
        ) : null}

        <DialogFooter>
          <MissingAnswerLine missing={missing} />
          <Button variant="ghost" size="sm" onClick={close} data-testid="close-promise-cancel">
            {t('map.hand.cancel')}
          </Button>
          <Button size="sm" busy={isSaving} busyLabel={tForm('saving')} disabled={isBlocked} onClick={() => void save()} data-testid="close-promise-save">
            {t('measures.addValue.add')}
          </Button>
        </DialogFooter>
      </div>
    </Dialog>
  );
}
