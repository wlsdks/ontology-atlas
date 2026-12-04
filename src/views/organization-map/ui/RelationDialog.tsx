import { useId, useMemo, useState } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { useRovingRadioGroup } from '@/shared/lib/keyboard/use-roving-radio-group';
import type { HandBasis } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { Button, controlClass, Dialog, DialogFooter, Textarea } from '@/shared/ui';
import { Input } from '@/shared/ui/fields/input';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';
import type { OrganizationMapDocument } from '@/widgets/organization-map';

import type { HandRefusal, RefusalField } from '../model/hand-refusal';
import {
  basisChoices,
  relationDraftReady,
  SENTENCE_COUNTER_FROM,
  SENTENCE_MAX_CHARS,
  sentenceLength,
  type RelationDraft,
} from '../model/relation-form';
import type { RelationOption } from '../model/relation-options';
import { HandRefusalText } from './HandRefusalText';
import { TypeGlyphSvg } from './TypeGlyphSvg';

export interface RelationSubmission {
  option: RelationOption;
  basis: HandBasis;
  by: string | null;
  when: string;
  sentence: string;
}

const LIST_ROW = cn(controlClass({ shape: 'row', size: 'sm', hoverSurface: 'lift' }), 'min-w-0 gap-2 rounded-chip px-2 text-left');
const LIST_ROW_CHECKED = 'bg-[color:var(--color-indigo-a16)] text-[color:var(--color-text-primary)]';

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
  const titleId = useId();
  const choices = basisChoices(roles.length);
  const [draft, setDraft] = useState<RelationDraft>(() => ({
    option: options.length === 1 ? 0 : null,
    basis: choices.length === 1 ? choices[0] : null,
    by: null,
    when: today,
    sentence: '',
  }));
  const [query, setQuery] = useState('');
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
  const shownRoles = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return needle ? roles.filter((role) => role.title.toLocaleLowerCase().includes(needle)) : roles;
  }, [query, roles]);
  const roleGroup = useRovingRadioGroup({
    value: draft.by ?? '',
    values: shownRoles.map((role) => role.slug),
    onChange: (by) => change({ by }, 'by'),
  });
  const ready = relationDraftReady(draft, today) && !saving;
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
  const legend = 'text-label leading-label font-[var(--font-weight-emphasis)] text-[color:var(--color-text-secondary)]';

  return (
    <Dialog open={open} onClose={onClose} size="md" labelledBy={titleId} testId="organization-map-relation-dialog" initialFocus="first">
      <div className="flex flex-col gap-5">
        <h2 id={titleId} className="flex flex-wrap items-center gap-x-1.5 text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
          {t('map.hand.relationTitle', { from: from.title, to: to.title })}
        </h2>

        <section className="flex flex-col gap-2" aria-label={t('map.hand.relationLabel')}>
          <h3 className={legend}>{t('map.hand.relationLabel')}</h3>
          {options.length === 1 ? (
            <p data-testid="organization-map-relation-only" className="text-body leading-body text-[color:var(--color-text-primary)]">{sentenceOf(options[0])}</p>
          ) : (
            <div {...optionGroup.groupProps} aria-label={t('map.hand.relationLabel')} className="-mx-2 flex flex-col">
              {options.map((option, index) => (
                <button
                  key={`${option.from}-${option.says}-${option.to}`}
                  type="button"
                  {...optionGroup.itemProps(index)}
                  data-testid="organization-map-relation-option"
                  data-says={option.says}
                  data-from={option.from}
                  className={cn(LIST_ROW, draft.option === index && LIST_ROW_CHECKED)}
                >
                  <span className="min-w-0 flex-1 text-body leading-body">{sentenceOf(option)}</span>
                </button>
              ))}
            </div>
          )}
          {fieldAlert('relation')}
        </section>

        <section className="flex flex-col gap-2" aria-label={t('map.hand.howYouKnow')}>
          <h3 className={legend}>{t('map.hand.howYouKnow')}</h3>
          {choices.length > 1 ? (
            <SegmentedControl<HandBasis>
              ariaLabel={t('map.hand.howYouKnow')}
              testId="organization-map-relation-basis"
              size="md"
              value={draft.basis ?? ('' as HandBasis)}
              onChange={(basis) => change({ basis }, 'basis')}
              options={choices.map((basis) => ({ value: basis, label: basis === 'said' ? t('map.hand.told') : t('map.hand.saw'), testId: `organization-map-relation-basis-${basis}` }))}
            />
          ) : (
            <div className="flex flex-col gap-1">
              <p data-testid="organization-map-relation-basis-only" className="text-body leading-body text-[color:var(--color-text-primary)]">{t('map.hand.saw')}</p>
              <p data-testid="organization-map-relation-no-roles" className="text-label leading-label text-[color:var(--color-text-tertiary)]">{t('map.hand.noRoles')}</p>
            </div>
          )}
          {fieldAlert('basis')}
        </section>

        {draft.basis === 'said' ? (
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto]">
            <section className="flex min-w-0 flex-col gap-2" aria-label={t('map.hand.byWhom')}>
              <h3 className={legend}>{t('map.hand.byWhom')}</h3>
              <Input
                size="sm"
                aria-label={t('map.hand.searchRoles')}
                placeholder={t('map.hand.searchRoles')}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                data-testid="organization-map-relation-role-search"
                className="w-full"
              />
              {shownRoles.length > 0 ? (
                <div {...roleGroup.groupProps} aria-label={t('map.hand.byWhom')} className="atlas-scroll-quiet -mx-2 flex max-h-40 flex-col overflow-y-auto">
                  {shownRoles.map((role, index) => (
                    <button
                      key={role.slug}
                      type="button"
                      {...roleGroup.itemProps(index)}
                      data-testid="organization-map-relation-role"
                      data-slug={role.slug}
                      className={cn(LIST_ROW, draft.by === role.slug && LIST_ROW_CHECKED)}
                    >
                      <TypeGlyphSvg type="role" size={12} className="flex-none text-[color:var(--color-text-tertiary)]" />
                      <span className="min-w-0 flex-1 truncate text-body leading-body">{role.title}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-label leading-label text-[color:var(--color-text-tertiary)]">{t('map.hand.noRoleMatch')}</p>
              )}
              {fieldAlert('by')}
            </section>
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
          </div>
        ) : null}

        <Textarea
          label={t('map.hand.sentence')}
          placeholder={t('map.hand.sentencePlaceholder')}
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
          <Button variant="ghost" size="sm" onClick={onClose} data-testid="organization-map-relation-cancel" className="atlas-touch-floor">
            {t('map.hand.cancel')}
          </Button>
          <Button size="sm" disabled={!ready} aria-busy={saving || undefined} onClick={() => void save()} data-testid="organization-map-relation-save" className="atlas-touch-floor">
            {t('map.hand.addRelation')}
          </Button>
        </DialogFooter>
      </div>
    </Dialog>
  );
}
