import { useId, useState } from 'react';
import { useTranslations } from 'use-intl';

import { closeKeepingUnsavedText, useUnsavedText } from '@/shared/lib/navigation/unsaved-text';
import { cn } from '@/shared/lib/cn';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { useRovingRadioGroup } from '@/shared/lib/keyboard/use-roving-radio-group';
import { basisChoices, SENTENCE_COUNTER_FROM, SENTENCE_MAX_CHARS, sentenceLength } from '@/shared/lib/organization/hand-statement';
import type { HandBasis } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { Button, Dialog, DialogFooter, Textarea } from '@/shared/ui';
import { Input } from '@/shared/ui/fields/input';
import { RadioDot, radioRowClass } from '@/shared/ui/fields/radio-row';
import { HAND_LEGEND, HowYouKnowFields, MissingAnswerLine } from '@/widgets/organization-hand-form';
import type { OrganizationMapDocument } from '@/widgets/organization-map';

import type { HandRefusal, RefusalField } from '../model/hand-refusal';
import { relationDraftMissing, type RelationDraft } from '../model/relation-form';
import type { RelationOption } from '../model/relation-options';
import { HandRefusalText } from './HandRefusalText';

export interface RelationSubmission {
  option: RelationOption;
  basis: HandBasis;
  by: string | null;
  when: string;
  sentence: string;
}

/**
 * The form a relation is made in, between two documents: the relation as a full sentence (both
 * ways where both are allowed, this document's own first), how the person knows it (told, by
 * which role and when, or saw it; never "written"), and one sentence of what they heard or saw.
 * Add relation is offered once the write's own checks would pass; a refusal stays in the form
 * beside the field it is about, with what was typed.
 */
export function RelationDialog({
  open,
  from,
  to,
  options,
  roles,
  today,
  documentOf,
  onSubmit,
  onClose,
  onShowTaken,
}: {
  open: boolean;
  from: OrganizationMapDocument;
  to: OrganizationMapDocument;
  options: readonly RelationOption[];
  /** The folder's role documents, the people a relation can have been told by. */
  roles: readonly OrganizationMapDocument[];
  today: string;
  documentOf: (slug: string) => OrganizationMapDocument | null;
  onSubmit: (submission: RelationSubmission) => Promise<HandRefusal | null>;
  onClose: () => void;
  onShowTaken: (slug: string) => void;
}) {
  const t = useTranslations('organization');
  const tForm = useTranslations('settings.projectForm.actions');
  const titleId = useId();
  const choices = basisChoices(roles.length);
  const [draft, setDraft] = useState<RelationDraft>(() => ({
    option: options.length === 1 ? 0 : null,
    basis: choices.length === 1 ? choices[0] : null,
    by: null,
    when: today,
    sentence: '',
  }));
  const [saving, setSaving] = useState(false);
  const [refusal, setRefusal] = useState<HandRefusal | null>(null);
  const change = (next: Partial<RelationDraft>, field: RefusalField) => {
    setDraft((current) => ({ ...current, ...next }));
    if (refusal?.field === field) setRefusal(null);
  };
  const titleOf = (slug: string) => documentOf(slug)?.title ?? '';
  const sentenceOf = (option: RelationOption) => {
    const words = { from: titleOf(option.from), to: titleOf(option.to) };
    return t.has(`map.hand.says.${option.says}`) ? t(`map.hand.says.${option.says}` as 'map.hand.says.about', words) : `${words.from} · ${option.says.replace(/_/gu, ' ')} · ${words.to}`;
  };
  const optionGroup = useRovingRadioGroup({
    value: draft.option ?? -1,
    values: options.map((_, index) => index),
    onChange: (option) => change({ option }, 'relation'),
  });
  useUnsavedText(draft.sentence.trim() !== '');
  // Escape, a press outside and Cancel ask first while something typed would go.
  const close = () => closeKeepingUnsavedText(onClose);
  const missing = relationDraftMissing(draft, today);
  const ready = missing === null && !saving;
  const length = sentenceLength(draft.sentence);

  const save = async () => {
    if (!ready || draft.option === null || draft.basis === null) return;
    setSaving(true);
    setRefusal(null);
    try {
      const told = draft.basis === 'said';
      const refused = await onSubmit({
        option: options[draft.option],
        basis: draft.basis,
        by: told ? draft.by : null,
        when: told ? draft.when : today,
        sentence: draft.sentence.trim(),
      });
      if (refused) setRefusal(refused);
    } finally {
      setSaving(false);
    }
  };

  const refusalAt = (field: RefusalField) =>
    refusal && refusal.field === field ? <HandRefusalText refusal={refusal} taken={refusal.taken ? documentOf(refusal.taken) : null} onShowTaken={onShowTaken} /> : undefined;
  const fieldAlert = (field: RefusalField) => {
    const text = refusalAt(field);
    return text ? <div role="alert" className="text-label leading-label text-[color:var(--color-danger-text)]">{text}</div> : null;
  };
  const legend = HAND_LEGEND;

  return (
    <Dialog open={open} onClose={close} size="md" labelledBy={titleId} testId="organization-map-relation-dialog" initialFocus="first">
      <div className="flex flex-col gap-5">
        <h2 id={titleId} className="flex flex-wrap items-center gap-x-1.5 text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
          {t('map.hand.relationTitle', { from: from.title, to: to.title })}
        </h2>

        <section className="flex flex-col gap-2" aria-label={t('map.hand.relationLabel')}>
          <h3 className={legend}>{t('map.hand.relationLabel')}</h3>
          {options.length === 1 ? (
            <p data-testid="organization-map-relation-only" className="text-body leading-body text-[color:var(--color-text-primary)]">{sentenceOf(options[0])}</p>
          ) : (
            <div {...optionGroup.groupProps} aria-label={t('map.hand.relationLabel')} className="grid gap-1.5">
              {options.map((option, index) => (
                <button
                  key={`${option.from}-${option.says}-${option.to}`}
                  type="button"
                  {...optionGroup.itemProps(index)}
                  data-testid="organization-map-relation-option"
                  data-says={option.says}
                  data-from={option.from}
                  className={radioRowClass(draft.option === index, 'px-3 py-2')}
                >
                  <span className="min-w-0 flex-1 text-body leading-body">{sentenceOf(option)}</span>
                  <RadioDot checked={draft.option === index} />
                </button>
              ))}
            </div>
          )}
          {fieldAlert('relation')}
        </section>

        <HowYouKnowFields
          roles={roles}
          basis={draft.basis}
          by={draft.by}
          onBasis={(basis) => change({ basis }, 'basis')}
          onBy={(by) => change({ by }, 'by')}
          basisAlert={fieldAlert('basis')}
          byAlert={fieldAlert('by')}
          testId="organization-map-relation"
          beside={(
            <Input
              type="date"
              size="sm"
              label={t('map.hand.when')}
              value={draft.when}
              max={today}
              onChange={(event) => change({ when: event.target.value }, 'when')}
              error={refusalAt('when')}
              data-testid="organization-map-relation-when"
              className="w-44"
            />
          )}
        />

        <Textarea
          label={t('map.hand.sentence')}
          placeholder={t(draft.basis === 'seen' ? 'map.hand.sentencePlaceholderSeen' : 'map.hand.sentencePlaceholder')}
          rows={2}
          autoGrow
          maxRows={4}
          value={draft.sentence}
          // One sentence on one line: a line break is never typed, Enter saves.
          onChange={(event) => change({ sentence: event.target.value.replace(/[\r\n]+/gu, ' ') }, 'sentence')}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !isImeComposing(event)) {
              event.preventDefault();
              void save();
            }
          }}
          hint={(
            <span className="flex items-start justify-between gap-3">
              <span>{t('map.hand.sentenceHelp')}</span>
              {length >= SENTENCE_COUNTER_FROM ? (
                <span
                  data-testid="organization-map-relation-count"
                  className={cn('shrink-0 tabular-nums', length > SENTENCE_MAX_CHARS && 'text-[color:var(--color-danger-text)]')}
                >
                  {t('map.hand.sentenceCount', { count: length, max: SENTENCE_MAX_CHARS })}
                </span>
              ) : null}
            </span>
          )}
          error={refusalAt('sentence')}
          data-testid="organization-map-relation-sentence"
          className="w-full"
        />

        {fieldAlert('general')}

        <DialogFooter>
          <MissingAnswerLine missing={missing} />
          <Button variant="ghost" size="sm" onClick={close} data-testid="organization-map-relation-cancel">
            {t('map.hand.cancel')}
          </Button>
          <Button size="sm" busy={saving} busyLabel={tForm('saving')} disabled={missing !== null} onClick={() => void save()} data-testid="organization-map-relation-save">
            {t('map.hand.addRelation')}
          </Button>
        </DialogFooter>
      </div>
    </Dialog>
  );
}
