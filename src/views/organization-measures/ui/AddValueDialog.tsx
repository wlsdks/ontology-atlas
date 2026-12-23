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
import { FailureDetails } from '@/shared/ui/status/failure-details';
import { HowYouKnowFields, type HandRole, MissingAnswerLine } from '@/widgets/organization-map';

import { valueDraftMissing, type ValueDraft, type ValueField, type ValueRefusal } from '../model/value-form';

/** Where a value goes: a goal, and its measure, or `null` for a goal without one whose name is typed. */
export interface AddValueTarget {
  goal: { slug: string; title: string };
  measure: { name: string; unit: string | null } | null;
}

/** What the form hands the write: the number and the cases as typed, the rest as chosen. */
export interface ValueSubmission {
  goal: string;
  name: string;
  value: string;
  basis: HandBasis;
  by: string | null;
  when: string;
  sample: string | null;
  sentence: string;
}

/**
 * The form a value of a goal's measure is added in by hand, a sibling of the Map's relation form:
 * for a goal with no measure of that name its name first, the number (the first field holds the
 * focus as the form opens; the measure's unit beside the number), the day (today
 * unless changed) with the number of cases beside it, how the person knows it (told, by which
 * role, or saw it; never "written"), and one sentence. Enter in the number or the sentence adds it
 * once the write's own checks on the day, the basis and the sentence would pass; whether the number
 * is a plain number is the write's to say, beside the number. A refusal keeps the form open with
 * what was typed. Escape closes it and the focus goes back to the button that opened it.
 */
export function AddValueDialog({
  target,
  roles,
  today,
  onSubmit,
  onClose,
}: {
  target: AddValueTarget;
  /** The folder's roles, the people a value can have been told by. */
  roles: readonly HandRole[];
  today: string;
  onSubmit: (submission: ValueSubmission) => Promise<ValueRefusal | null>;
  onClose: () => void;
}) {
  const t = useTranslations('organization');
  const tForm = useTranslations('settings.projectForm.actions');
  const knownFailure = useKnownFailure();
  const tFailure = useTranslations('acpChat.trouble');
  const titleId = useId();
  const valueId = useId();
  const valueLabelId = useId();
  const choices = basisChoices(roles.length);
  const [draft, setDraft] = useState<ValueDraft>(() => ({
    name: target.measure?.name ?? '',
    value: '',
    when: today,
    sample: '',
    basis: choices.length === 1 ? choices[0] : null,
    by: null,
    sentence: '',
  }));
  const [saving, setSaving] = useState(false);
  const [refusal, setRefusal] = useState<ValueRefusal | null>(null);
  const change = (next: Partial<ValueDraft>, field: ValueField) => {
    setDraft((current) => ({ ...current, ...next }));
    if (refusal?.field === field) setRefusal(null);
  };
  useUnsavedText([target.measure ? '' : draft.name, draft.value, draft.sample, draft.sentence].some((text) => text.trim() !== ''));
  // Escape, a press outside and Cancel ask first while something typed would go.
  const close = () => closeKeepingUnsavedText(onClose);
  const missing = valueDraftMissing(draft, today);
  const ready = missing === null && !saving;
  const length = sentenceLength(draft.sentence);
  const unit = target.measure?.unit ?? null;

  const save = async () => {
    if (!ready || draft.basis === null) return;
    setSaving(true);
    setRefusal(null);
    try {
      const told = draft.basis === 'said';
      const sample = draft.sample.trim();
      const refused = await onSubmit({
        goal: target.goal.slug,
        name: draft.name.trim(),
        value: draft.value.trim(),
        basis: draft.basis,
        by: told ? draft.by : null,
        when: draft.when,
        sample: sample === '' ? null : sample,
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

  const refusalAt = (field: ValueField) => {
    if (!refusal || refusal.field !== field) return undefined;
    return <span data-testid="measure-add-value-refusal" data-field={field}>{t(refusal.key as 'map.hand.refusal.general')}</span>;
  };
  const fieldAlert = (field: ValueField) => {
    const text = refusalAt(field);
    return text ? <div role="alert" className="text-label leading-label text-[color:var(--color-danger-text)]">{text}</div> : null;
  };

  return (
    <Dialog open onClose={close} size="md" labelledBy={titleId} testId="measure-add-value-dialog" initialFocus="first">
      <div className="flex flex-col gap-5">
        <h2 id={titleId} className="text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
          {target.measure
            ? t('measures.addValue.title', { name: target.measure.name })
            : t('measures.addValue.titleNew', { goal: target.goal.title })}
        </h2>

        {/* A new measure is named before it is counted: its name is the first field, so it opens focused. */}
        {target.measure ? null : (
          <Input
            label={t('measures.addValue.name')}
            placeholder={t('measures.addValue.namePlaceholder')}
            value={draft.name}
            onChange={(event) => change({ name: event.target.value }, 'name')}
            error={refusalAt('name')}
            data-testid="measure-add-value-name"
            className="w-full"
          />
        )}

        <div className="flex flex-col gap-1">
          <label id={valueLabelId} htmlFor={valueId} className={fieldLabel()}>{t('measures.addValue.value')}</label>
          <div className="flex min-w-0 items-start gap-2">
            <Input
              id={valueId}
              labelledBy={valueLabelId}
              inputMode="decimal"
              autoComplete="off"
              spellCheck={false}
              placeholder={t('measures.addValue.valuePlaceholder')}
              value={draft.value}
              onChange={(event) => change({ value: event.target.value }, 'value')}
              onKeyDown={saveOnEnter}
              error={refusalAt('value')}
              data-testid="measure-add-value-number"
              className="w-44 tabular-nums"
            />
            {unit ? (
              <span data-testid="measure-add-value-unit" className="flex h-[var(--control-h-md)] items-center text-body leading-body text-[color:var(--color-text-secondary)]">
                {unit}
              </span>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-start gap-4">
          <Input
            type="date"
            size="sm"
            label={t('measures.addValue.when')}
            value={draft.when}
            max={today}
            onChange={(event) => change({ when: event.target.value }, 'when')}
            error={refusalAt('when')}
            data-testid="measure-add-value-when"
            className="w-44"
          />
          <Input
            size="sm"
            inputMode="numeric"
            autoComplete="off"
            label={t('measures.addValue.sample')}
            placeholder={t('measures.addValue.samplePlaceholder')}
            value={draft.sample}
            onChange={(event) => change({ sample: event.target.value }, 'sample')}
            error={refusalAt('sample')}
            data-testid="measure-add-value-sample"
            className="w-28 tabular-nums"
          />
        </div>

        <HowYouKnowFields
          roles={roles}
          basis={draft.basis}
          by={draft.by}
          onBasis={(basis) => change({ basis }, 'basis')}
          onBy={(by) => change({ by }, 'by')}
          basisAlert={fieldAlert('basis')}
          byAlert={fieldAlert('by')}
          testId="measure-add-value"
        />

        <Textarea
          label={t('measures.sentenceLabel')}
          placeholder={t(draft.basis === 'seen' ? 'measures.addValue.sentencePlaceholderSeen' : 'measures.addValue.sentencePlaceholder')}
          rows={2}
          autoGrow
          maxRows={4}
          value={draft.sentence}
          // One sentence on one line: a line break is never typed, Enter adds.
          onChange={(event) => change({ sentence: event.target.value.replace(/[\r\n]+/gu, ' ') }, 'sentence')}
          onKeyDown={saveOnEnter}
          hint={(
            <span className="flex items-start justify-between gap-3">
              <span>{t('measures.addValue.sentenceHelp')}</span>
              {length >= SENTENCE_COUNTER_FROM ? (
                <span className={cn('shrink-0 tabular-nums', length > SENTENCE_MAX_CHARS && 'text-[color:var(--color-danger-text)]')}>
                  {t('map.hand.sentenceCount', { count: length, max: SENTENCE_MAX_CHARS })}
                </span>
              ) : null}
            </span>
          )}
          error={refusalAt('sentence')}
          data-testid="measure-add-value-sentence"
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
          <Button variant="ghost" size="sm" onClick={close} data-testid="measure-add-value-cancel">
            {t('map.hand.cancel')}
          </Button>
          <Button size="sm" busy={saving} busyLabel={tForm('saving')} disabled={missing !== null} onClick={() => void save()} data-testid="measure-add-value-save">
            {t('measures.addValue.add')}
          </Button>
        </DialogFooter>
      </div>
    </Dialog>
  );
}
