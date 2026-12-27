import { useId, useState, type KeyboardEvent } from 'react';
import { useTranslations } from 'use-intl';

import { closeKeepingUnsavedText, useUnsavedText } from '@/shared/lib/navigation/unsaved-text';
import { cn } from '@/shared/lib/cn';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { basisChoices, SENTENCE_COUNTER_FROM, SENTENCE_MAX_CHARS, sentenceLength } from '@/shared/lib/organization/hand-statement';
import { useKnownFailure } from '@/shared/lib/organization/use-known-failure';
import type { HandBasis } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { Button, Dialog, DialogFooter, Textarea } from '@/shared/ui';
import { fieldLabel } from '@/shared/ui/control-class';
import { Input } from '@/shared/ui/fields/input';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';
import { FailureDetails } from '@/shared/ui/status/failure-details';
import { HowYouKnowFields, type HandRole, MissingAnswerLine } from '@/widgets/organization-hand-form';

import { targetDraftMissing, type TargetBound, type TargetDraft, type TargetField, type TargetRefusal } from '../model/target-form';

/** The measure a target is set for: its goal, its name and its unit. */
export interface SetTargetTarget {
  goal: { slug: string; title: string };
  measure: { name: string; unit: string | null };
}

/** What the form hands the write: the number and the judged day as typed, the rest as chosen. */
export interface TargetSubmission {
  goal: string;
  name: string;
  bound: TargetBound;
  value: string;
  judged: string | null;
  basis: HandBasis;
  by: string | null;
  sentence: string;
}

/**
 * The form a target is set in by hand for a measure that has none, a sibling of Add a value: the
 * number first (it holds the focus as the form opens; the measure's unit beside it), whether the
 * value should be at most or at least that, the day it is judged on if there is one, how the person
 * knows it (told, by which role, or saw it; never "written"), and one sentence. It is dated today,
 * the day it is set down. Enter in the number or the sentence sets it once how it is known and the
 * sentence would pass; whether the number is a plain number is the write's to say, beside the
 * number. A refusal keeps the form open with what was typed.
 */
export function SetTargetDialog({
  target,
  roles,
  onSubmit,
  onClose,
}: {
  target: SetTargetTarget;
  /** The folder's roles, the people a target can have been told by. */
  roles: readonly HandRole[];
  onSubmit: (submission: TargetSubmission) => Promise<TargetRefusal | null>;
  onClose: () => void;
}) {
  const t = useTranslations('organization');
  const tForm = useTranslations('settings.projectForm.actions');
  const knownFailure = useKnownFailure();
  const tFailure = useTranslations('agentTalk.trouble');
  const titleId = useId();
  const valueId = useId();
  const valueLabelId = useId();
  const judgedHelpId = useId();
  const choices = basisChoices(roles.length);
  const [draft, setDraft] = useState<TargetDraft>(() => ({
    bound: 'at_most',
    value: '',
    judged: '',
    basis: choices.length === 1 ? choices[0] : null,
    by: null,
    sentence: '',
  }));
  const [saving, setSaving] = useState(false);
  const [refusal, setRefusal] = useState<TargetRefusal | null>(null);
  const change = (next: Partial<TargetDraft>, field: TargetField) => {
    setDraft((current) => ({ ...current, ...next }));
    if (refusal?.field === field) setRefusal(null);
  };
  useUnsavedText([draft.value, draft.judged, draft.sentence].some((text) => text.trim() !== ''));
  // Escape, a press outside and Cancel ask first while something typed would go.
  const close = () => closeKeepingUnsavedText(onClose);
  const missing = targetDraftMissing(draft);
  const ready = missing === null && !saving;
  const length = sentenceLength(draft.sentence);
  const unit = target.measure.unit;

  const save = async () => {
    if (!ready || draft.basis === null) return;
    setSaving(true);
    setRefusal(null);
    try {
      const judged = draft.judged.trim();
      const refused = await onSubmit({
        goal: target.goal.slug,
        name: target.measure.name,
        bound: draft.bound,
        value: draft.value.trim(),
        judged: judged === '' ? null : judged,
        basis: draft.basis,
        by: draft.basis === 'said' ? draft.by : null,
        sentence: draft.sentence.trim(),
      });
      if (refused) setRefusal(refused);
    } finally {
      setSaving(false);
    }
  };
  const generalReason = knownFailure(refusal?.code);
  const saveOnEnter = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || isImeComposing(event)) return;
    event.preventDefault();
    void save();
  };

  const refusalAt = (field: TargetField) => {
    if (!refusal || refusal.field !== field) return undefined;
    return <span data-testid="measure-set-target-refusal" data-field={field}>{t(refusal.key as 'map.hand.refusal.general')}</span>;
  };
  const fieldAlert = (field: TargetField) => {
    const text = refusalAt(field);
    return text ? <div role="alert" className="text-label leading-label text-[color:var(--color-danger-text)]">{text}</div> : null;
  };

  return (
    <Dialog open onClose={close} size="md" labelledBy={titleId} testId="measure-set-target-dialog" initialFocus="first">
      <div className="flex flex-col gap-5">
        <h2 id={titleId} className="text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
          {t('measures.setTarget.title', { name: target.measure.name })}
        </h2>

        {/* The number first, so it opens focused; the side it is met on stands on the same line. */}
        <div className="flex flex-col gap-1">
          <label id={valueLabelId} htmlFor={valueId} className={fieldLabel()}>{t('measures.setTarget.value')}</label>
          <div className="flex min-w-0 flex-wrap items-start gap-x-3 gap-y-2">
            <div className="flex min-w-0 items-start gap-2">
              <Input
                id={valueId}
                labelledBy={valueLabelId}
                inputMode="decimal"
                autoComplete="off"
                spellCheck={false}
                placeholder={t('measures.setTarget.valuePlaceholder')}
                value={draft.value}
                onChange={(event) => change({ value: event.target.value }, 'value')}
                onKeyDown={saveOnEnter}
                error={refusalAt('value')}
                data-testid="measure-set-target-number"
                className="w-44 tabular-nums"
              />
              {unit ? (
                <span data-testid="measure-set-target-unit" className="flex h-[var(--control-h-md)] items-center text-body leading-body text-[color:var(--color-text-secondary)]">
                  {unit}
                </span>
              ) : null}
            </div>
            {/* Centred on the number's line, which a refusal under the number does not move. */}
            <span className="flex h-[var(--control-h-md)] items-center">
              <SegmentedControl<TargetBound>
                ariaLabel={t('measures.setTarget.bound')}
                testId="measure-set-target-bound"
                size="md"
                value={draft.bound}
                onChange={(bound) => change({ bound }, 'bound')}
                options={[
                  { value: 'at_most', label: t('measures.setTarget.atMost'), testId: 'measure-set-target-at-most' },
                  { value: 'at_least', label: t('measures.setTarget.atLeast'), testId: 'measure-set-target-at-least' },
                ]}
              />
            </span>
          </div>
          {fieldAlert('bound')}
        </div>

        <div className="flex flex-col gap-1">
          <Input
            type="date"
            label={t('measures.setTarget.judged')}
            placeholder={t('measures.setTarget.judgedPlaceholder')}
            aria-describedby={judgedHelpId}
            value={draft.judged}
            onChange={(event) => change({ judged: event.target.value }, 'judged')}
            error={refusalAt('judged')}
            data-testid="measure-set-target-judged"
            className="w-44"
          />
          {/* Its own line, not the field's hint, so it does not wrap at the field's width. */}
          <p id={judgedHelpId} className="text-label leading-label text-[color:var(--color-text-quaternary)]">{t('measures.setTarget.judgedHelp')}</p>
        </div>

        <HowYouKnowFields
          roles={roles}
          basis={draft.basis}
          by={draft.by}
          onBasis={(basis) => change({ basis }, 'basis')}
          onBy={(by) => change({ by }, 'by')}
          basisAlert={fieldAlert('basis')}
          byAlert={fieldAlert('by')}
          testId="measure-set-target"
        />

        <Textarea
          label={t('measures.sentenceLabel')}
          placeholder={t(draft.basis === 'seen' ? 'measures.setTarget.sentencePlaceholderSeen' : 'measures.setTarget.sentencePlaceholder')}
          rows={2}
          autoGrow
          maxRows={4}
          value={draft.sentence}
          // One sentence on one line: a line break is never typed, Enter sets the target.
          onChange={(event) => change({ sentence: event.target.value.replace(/[\r\n]+/gu, ' ') }, 'sentence')}
          onKeyDown={saveOnEnter}
          hint={(
            <span className="flex items-start justify-between gap-3">
              <span>{t('measures.setTarget.sentenceHelp')}</span>
              {length >= SENTENCE_COUNTER_FROM ? (
                <span className={cn('shrink-0 tabular-nums', length > SENTENCE_MAX_CHARS && 'text-[color:var(--color-danger-text)]')}>
                  {t('map.hand.sentenceCount', { count: length, max: SENTENCE_MAX_CHARS })}
                </span>
              ) : null}
            </span>
          )}
          error={refusalAt('sentence')}
          data-testid="measure-set-target-sentence"
          className="w-full"
        />

        {refusal?.field === 'general' ? (
          <div className="flex min-w-0 flex-col gap-1">
            {fieldAlert('general')}
            {generalReason ? <p className="text-label leading-label text-[color:var(--color-danger-text)]">{generalReason}</p> : null}
            <FailureDetails label={tFailure('details')} raw={refusal.code} />
          </div>
        ) : null}

        <DialogFooter>
          <MissingAnswerLine missing={missing} />
          <Button variant="ghost" size="sm" onClick={close} data-testid="measure-set-target-cancel">
            {t('map.hand.cancel')}
          </Button>
          <Button size="sm" busy={saving} busyLabel={tForm('saving')} disabled={missing !== null} onClick={() => void save()} data-testid="measure-set-target-save">
            {t('measures.setTarget.save')}
          </Button>
        </DialogFooter>
      </div>
    </Dialog>
  );
}
