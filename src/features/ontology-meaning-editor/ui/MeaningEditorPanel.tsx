import { Fragment, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronLeft, Plus } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'use-intl';

import {
  eligibleRelationTargets,
  IMPACT_EDIT_RELATIONS,
  RELATION_EDGE_TYPE,
  relationsAllowedFor,
  type MeaningEditRelation,
} from '@/entities/knowledge-graph';
import { backToOwnWords, clashingFields, followFile, showFileText, type HeldWords } from '@/shared/lib/edit-provenance/words-over-file';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { closeKeepingUnsavedText, useUnsavedText } from '@/shared/lib/navigation/unsaved-text';
import { useKeptScroll } from '@/shared/lib/navigation/use-kept-scroll';
import { useEscapeLayer } from '@/shared/lib/overlays/escape-layers';
import type { RelationRequest } from '@/shared/lib/vault-folder/native-vault/tauri-vault-edit';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { nameOrder } from '@/shared/lib/locale-text/text-order';
import { Button, CloseButton, RowButton, Surface, Textarea } from '@/shared/ui';
import { fieldLabel } from '@/shared/ui/control-class';
import { Input } from '@/shared/ui/fields/input';
import { OutsideChangeChoice, useSaveOverLabel } from '@/shared/ui/fields/outside-change-choice';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';
import { OntologyMapKindGlyph } from '@/shared/ui/ontology-node/map-kind-glyph';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

export interface MeaningEditorNode {
  id: string;
  slug: string;
  title: string;
  kind: string;
  names?: readonly string[];
  domainTitle?: string | null;
}

export interface MeaningEditorSource extends MeaningEditorNode {
  frontmatter: Record<string, unknown>;
}

export interface MeaningEditorRelationRow {
  relation: MeaningEditRelation;
  direction: 'out' | 'in';
  otherId: string;
  otherTitle: string;
  why: string | null;
}

export interface MeaningEditorPreview {
  sourceId: string;
  targetId: string;
  relationType: string;
  phase: 'draft' | 'committing';
}

export type MeaningEditorWrite = 'added' | 'changed' | 'removed';

const RELATION_ORDER: readonly MeaningEditRelation[] = ['dependsOn', 'relates', 'contains', 'isA'];

/** The other concept's name is drawn in its own ink inside the sentence, so the sentence is split at it. */
const NAME_MARK = '\u0001';

/** A move to another concept, or out of the editor, takes the form with it. */
const REPLACED_BY = ['p', 'workbench'] as const;

const NEW_RELATION = 'new';

interface Draft {
  /** The row it was opened from, or `NEW_RELATION`. */
  key: string;
  /** The other concept whose document holds the relation, or null when this concept's does. */
  declaredBy: string | null;
  relation: MeaningEditRelation;
  targetId: string;
  why: string;
  /** The reason the document gave when the draft opened, or was last shown. */
  openedWhy: string;
  /** The person's reason, put aside while they read the document's. */
  asideWhy?: string | undefined;
  /** The document changed the reason under the one typed here. */
  isAsked?: boolean;
  from: { relation: MeaningEditRelation; targetId: string } | null;
}

const hasOwnReason = (draft: Draft) => draft.why !== draft.openedWhy || draft.asideWhy !== undefined;

const wordsOf = ({ why, openedWhy, asideWhy, isAsked }: Draft): HeldWords<{ why: string }> => ({
  opened: { why: openedWhy },
  values: { why },
  aside: asideWhy === undefined ? null : { why: asideWhy },
  asked: isAsked ? ['why'] : [],
});

const withWords = (draft: Draft, { opened, values, aside, asked }: HeldWords<{ why: string }>): Draft => ({
  ...draft,
  why: values.why,
  openedWhy: opened.why,
  asideWhy: aside?.why,
  isAsked: asked.length > 0,
});

const rowKey = (row: MeaningEditorRelationRow) => `${row.direction}:${row.relation}:${row.otherId}`;

/**
 * A concept's relations beside the map, one of two views at a time: the list of what is written, and
 * one relation being changed or added. Opened for one relation, or for a concept with none, it is
 * that one view alone and leaving it closes the editor.
 */
export function MeaningEditorPanel({
  open,
  source,
  inside = null,
  candidates,
  relations,
  initialRelation = 'dependsOn',
  initialTargetId = null,
  initialWhy = '',
  onPreview,
  onApply,
  onSearch,
  onClose,
  onExited,
  className,
}: {
  open: boolean;
  source: MeaningEditorSource;
  /** Which concept holds this one, as a sentence; its own document says it, so no row here does. */
  inside?: string | null;
  candidates: readonly MeaningEditorNode[];
  relations: readonly MeaningEditorRelationRow[];
  initialRelation?: MeaningEditRelation;
  initialTargetId?: string | null;
  initialWhy?: string;
  onPreview: (preview: MeaningEditorPreview | null) => void;
  /**
   * Writes the relation into this concept's document, or into `declaredBy`'s when another concept
   * holds it; answers whether the note changed.
   */
  onApply: (request: RelationRequest, what: MeaningEditorWrite, targetTitle: string, declaredBy: string | null) => Promise<boolean>;
  /** Command K, which the map's own shortcut leaves alone while a field has the keyboard. */
  onSearch?: () => void;
  onClose: () => void;
  onExited?: () => void;
  className?: string;
}) {
  const t = useTranslations('meaningEditor');
  const locale = useLocale();
  const format = useFormatter();
  const listId = useId();
  const relationLabelId = useId();
  const focusIntent = useFocusIntent();
  const sectionRef = useRef<HTMLElement>(null);
  const addRef = useRef<HTMLButtonElement | null>(null);
  const targetRef = useRef<HTMLInputElement>(null);
  const whyRef = useRef<HTMLTextAreaElement>(null);
  const emptyDraft = (): Draft => ({ key: NEW_RELATION, declaredBy: null, relation: relationsAllowedFor(source.kind)[0] ?? 'dependsOn', targetId: '', why: '', openedWhy: '', from: null });
  const opening = () => {
    // Opened for a relation nobody has written yet, the form adds it: there is nothing to cut or to change.
    if (initialTargetId && !relations.some((row) => row.direction === 'out' && row.relation === initialRelation && row.otherId === initialTargetId)) {
      return { draft: { ...emptyDraft(), relation: initialRelation, targetId: initialTargetId, why: initialWhy }, alone: true };
    }
    if (initialTargetId) {
      const draft: Draft = {
        key: `out:${initialRelation}:${initialTargetId}`,
        declaredBy: null,
        relation: initialRelation,
        targetId: initialTargetId,
        why: initialWhy,
        openedWhy: initialWhy,
        from: { relation: initialRelation, targetId: initialTargetId },
      };
      return { draft, alone: true };
    }
    return relations.length === 0 ? { draft: emptyDraft(), alone: true } : { draft: null, alone: false };
  };
  const [first] = useState(opening);
  const [draft, setDraft] = useState<Draft | null>(first.draft);
  /** No list behind the one relation: leaving it closes the editor. */
  const [alone, setAlone] = useState(first.alone);
  /** Drafts left with a reason of their own, by the row that opens each again. */
  const [kept, setKept] = useState<Readonly<Record<string, Draft>>>({});
  const [query, setQuery] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openings, setOpenings] = useState(0);
  const listScroll = useKeptScroll(`relation-editor:${listId}:${openings}`);

  /* Reopening reuses this mounted instance, so opening starts from what it was opened for. */
  const openKey = `${open}:${initialRelation}:${initialTargetId ?? ''}`;
  const [openedWith, setOpenedWith] = useState(openKey);
  if (openKey !== openedWith) {
    // Adjusted during render so a stale draft never paints.
    setOpenedWith(openKey);
    if (open) {
      const next = opening();
      setDraft(next.draft);
      setAlone(next.alone);
      setKept({});
      setOpenings((count) => count + 1);
      setQuery(null);
      setSaving(false);
      setError(null);
    }
  }

  const openedRow = draft ? relations.find((row) => rowKey(row) === draft.key) : undefined;
  /** The reason the document gives now; a relation being added, or taken out meanwhile, has none to compare. */
  const writtenWhy = openedRow ? { why: openedRow.why ?? '' } : null;
  if (draft && writtenWhy && !saving) {
    const words = wordsOf(draft);
    const followed = followFile(words, writtenWhy);
    if (followed !== words) setDraft(withWords(draft, followed));
  }
  const hasClash = draft !== null && writtenWhy !== null && !saving && clashingFields(wordsOf(draft), writtenWhy).length > 0;
  const applyLabel = useSaveOverLabel(hasClash, t('apply'));

  const candidateById = useMemo(() => new Map(candidates.map((c) => [c.id, c])), [candidates]);
  const holder = draft?.declaredBy ? candidateById.get(draft.declaredBy) ?? null : source;
  const target = draft ? candidateById.get(draft.targetId) ?? null : null;
  const picking = draft !== null && (query !== null || !target);
  const matches = useMemo(
    () =>
      picking && draft && holder
        ? eligibleRelationTargets(
            holder,
            candidates.map((c) => ({ ...c, names: c.names ?? [c.title] })),
            draft.relation,
            query ?? '',
          ).slice(0, 8)
        : [],
    [candidates, draft, holder, picking, query],
  );
  const releaseUnsaved = useUnsavedText(open && ((draft !== null && hasOwnReason(draft)) || Object.keys(kept).length > 0), REPLACED_BY);
  const whyRequired = draft?.relation === 'dependsOn';
  const canApply = Boolean(draft && target) && (!whyRequired || Boolean(draft?.why.trim()));
  const groups = useMemo(() => {
    const sorted = relations.toSorted(
      (a, b) =>
        RELATION_ORDER.indexOf(a.relation) - RELATION_ORDER.indexOf(b.relation) || nameOrder(locale)(a.otherTitle, b.otherTitle),
    );
    return [
      { heading: 'writtenHere' as const, rows: sorted.filter((row) => row.direction === 'out') },
      { heading: 'writtenElsewhere' as const, rows: sorted.filter((row) => row.direction === 'in') },
    ].filter((group) => group.rows.length > 0);
  }, [locale, relations]);

  useEffect(() => {
    if (!open || !draft || !target || !holder) {
      onPreview(null);
      return;
    }
    onPreview({
      sourceId: holder.id,
      targetId: target.id,
      relationType: RELATION_EDGE_TYPE[draft.relation],
      phase: saving ? 'committing' : 'draft',
    });
    return () => onPreview(null);
  }, [draft, holder, onPreview, open, saving, target]);

  // The view that opens takes the keyboard: the field to fill in, or the panel, whose list starts at its top.
  useEffect(() => {
    if (open) (targetRef.current?.value === '' ? targetRef.current : sectionRef.current)?.focus({ preventScroll: true });
  }, [open, openings]);

  const close = () => closeKeepingUnsavedText(onClose);

  const rowButtons = () => [...(sectionRef.current?.querySelectorAll<HTMLElement>('[data-relation-key]') ?? [])];

  /** Back to the list, or out of an editor that has none; a reason typed here waits for its row. */
  const leaveDraft = (how: 'kept' | 'dropped' | 'written') => {
    if (!draft) return;
    if (alone) {
      if (how === 'kept') {
        close();
        return;
      }
      releaseUnsaved();
      onClose();
      return;
    }
    const { key } = draft;
    const at = groups.flatMap((group) => group.rows).findIndex((row) => rowKey(row) === key);
    setKept(({ [key]: _left, ...rest }) => (how === 'kept' && hasOwnReason(draft) ? { ...rest, [key]: draft } : rest));
    setDraft(null);
    setQuery(null);
    setError(null);
    focusIntent.focus(() => {
      const rows = rowButtons();
      return rows.find((row) => row.dataset.relationKey === key) ?? (at === -1 ? addRef.current : rows[Math.min(at, rows.length - 1)] ?? addRef.current);
    });
  };

  const write = async (request: RelationRequest, what: MeaningEditorWrite, targetTitle: string) => {
    if (!draft) return;
    setSaving(true);
    setError(null);
    try {
      if (await onApply(request, what, targetTitle, draft.declaredBy)) {
        // A reason put aside is in no document, so it stays with its row.
        if (draft.asideWhy === undefined || what === 'removed') leaveDraft('written');
        else setDraft({ ...draft, openedWhy: draft.why });
      }
      else setError(t('noChanges'));
    } catch {
      setError(t('saveError'));
    } finally {
      setSaving(false);
    }
  };

  const writtenRelation = () => {
    const other = draft?.from ? candidateById.get(draft.from.targetId) : null;
    return draft?.from && other ? { relation: draft.from.relation, target: other.slug, targetKind: other.kind } : null;
  };

  const apply = () => {
    if (!draft || !target || !canApply || saving) return;
    const from = writtenRelation();
    void write(
      { ...(from ? { from } : {}), to: { relation: draft.relation, target: target.slug, targetKind: target.kind }, why: draft.why },
      draft.from ? 'changed' : 'added',
      target.title,
    );
  };

  const remove = () => {
    const from = writtenRelation();
    if (!from || saving) return;
    void write({ from }, 'removed', candidateById.get(draft!.from!.targetId)!.title);
  };

  const openRow = (row: MeaningEditorRelationRow) => {
    const key = rowKey(row);
    const targetId = row.direction === 'out' ? row.otherId : source.id;
    setError(null);
    setQuery(null);
    setDraft(
      kept[key] ?? {
        key,
        declaredBy: row.direction === 'out' ? null : row.otherId,
        relation: row.relation,
        targetId,
        why: row.why ?? '',
        openedWhy: row.why ?? '',
        from: { relation: row.relation, targetId },
      },
    );
    focusIntent.focus(whyRef);
  };

  const startAdd = () => {
    setError(null);
    setQuery(null);
    setDraft(kept[NEW_RELATION] ?? emptyDraft());
    focusIntent.focus(kept[NEW_RELATION]?.targetId ? whyRef : targetRef);
  };

  const chooseTarget = (id: string) => {
    setDraft((current) => (current ? { ...current, targetId: id } : current));
    setQuery(null);
    whyRef.current?.focus();
  };

  // The list of concepts belongs to the form until one is picked; after that it opens over the choice.
  useEscapeLayer({
    open,
    onEscape: () => {
      if (saving) return;
      if (draft && target && query !== null) setQuery(null);
      else if (draft) leaveDraft('kept');
      else close();
    },
    within: [sectionRef],
  });

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (saving) return;
    if (onSearch && (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && event.code === 'KeyK') {
      event.preventDefault();
      event.stopPropagation();
      onSearch();
      return;
    }
    if (event.key !== 'Enter' || event.shiftKey || isImeComposing(event)) return;
    const field = event.target as HTMLElement;
    if (field.tagName !== 'INPUT' && field.tagName !== 'TEXTAREA') return;
    event.preventDefault();
    if (picking && field === targetRef.current) {
      if (matches[0]) chooseTarget(matches[0].id);
      return;
    }
    if (!hasClash) apply();
  };

  const sentenceOf = (row: MeaningEditorRelationRow, name: string) =>
    t(`${row.direction === 'out' ? 'outgoing' : 'incoming'}.${row.relation}`, { name });
  const allowed = relationsAllowedFor(holder?.kind ?? source.kind);

  return (
    <Surface
      open={open}
      onExited={onExited}
      className={[
        'w-[var(--map-panel-width)]',
        open ? 'pointer-events-auto' : 'pointer-events-none',
        className ?? '',
      ].join(' ')}
    >
      <section
        ref={sectionRef}
        role="group"
        tabIndex={-1}
        aria-label={t('ariaLabel', { name: source.title })}
        data-testid="meaning-editor-panel"
        data-meaning-editor-step={draft ? 'edit' : 'list'}
        onKeyDown={handleKeyDown}
        className="flex max-h-[var(--map-panel-max-height)] w-full flex-col overflow-hidden rounded-[var(--map-panel-radius)] border border-[color:var(--map-panel-border)] bg-[color:var(--map-panel-surface)] shadow-[var(--map-panel-shadow)] outline-hidden"
      >
        <header className="flex shrink-0 items-start gap-2 border-b border-[color:var(--map-panel-divider)] px-[var(--map-panel-pad)] pb-3 pt-[15px]">
          <span className="min-w-0 flex-1">
            {draft && !alone ? (
              <Button
                variant="ghost"
                size="sm"
                className="-ml-2 mb-1"
                onClick={() => leaveDraft('kept')}
                disabled={saving}
                data-testid="meaning-editor-back"
              >
                <ChevronLeft size={ICON_SIZE.sm} aria-hidden />
                {t('back')}
              </Button>
            ) : null}
            <h2 className="truncate text-title font-[var(--font-weight-strong)] leading-title text-[color:var(--map-panel-text-primary)]">
              {!draft ? t('title') : openedRow ? sentenceOf(openedRow, openedRow.otherTitle) : t(draft.from ? 'editOne' : 'add')}
            </h2>
            <p data-testid="meaning-editor-about" className="mt-1 text-label leading-label text-[color:var(--map-panel-text-tertiary)]">
              {draft
                ? draft.declaredBy && holder
                  ? t('writtenIn', { name: holder.title })
                  : [source.title, inside].filter(Boolean).join(' · ')
                : [source.title, inside, t('count', { count: relations.length })].filter(Boolean).join(' · ')}
            </p>
          </span>
          <CloseButton label={t('close')} onClick={close} disabled={saving} />
        </header>

        {draft ? (
          <div
            data-testid="meaning-editor-form"
            className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] content-start gap-3 overflow-y-auto overscroll-contain px-[var(--map-panel-pad)] py-4"
          >
            <div className="flex flex-col gap-1.5">
              {/* Each field's title names the program that reads the value (tests/contract/controls/field-help-consumers.contract.test.ts). */}
              <span id={relationLabelId} title={t('relationHelp')} className={fieldLabel()}>
                {t('relation')}
              </span>
              <SegmentedControl
                labelledBy={relationLabelId}
                variant="chips"
                size="md"
                fill
                className="grid grid-cols-2 [&>button]:justify-start [&>button:last-child:nth-child(odd)]:col-span-2"
                value={draft.relation}
                onChange={(relation) => {
                  const keep = target && holder && eligibleRelationTargets(holder, [{ ...target, names: [target.title] }], relation, '').length > 0;
                  setDraft({ ...draft, relation, targetId: keep ? draft.targetId : '' });
                }}
                testId="meaning-editor-relation"
                options={RELATION_ORDER.filter((value) => allowed.includes(value)).map((value) => ({
                  value,
                  testId: `meaning-editor-relation-${value}`,
                  label: t(`relationName.${value}`),
                }))}
              />
              <p data-testid="meaning-editor-relation-help" className="text-label leading-label text-[color:var(--map-panel-text-tertiary)]">
                {t(`relationHint.${draft.relation}`)}
              </p>
            </div>
            <div
              className="flex flex-col gap-1"
              onBlur={(event) => {
                if (target && !event.currentTarget.contains(event.relatedTarget)) setQuery(null);
              }}
            >
              <Input
                ref={targetRef}
                label={
                  <span
                    title={t('targetHelp', {
                      relations: format.list(IMPACT_EDIT_RELATIONS.map((value) => t(`relationName.${value}`)), { type: 'conjunction' }),
                    })}
                  >
                    {t('target')}
                  </span>
                }
                className="w-full"
                value={query ?? target?.title ?? ''}
                placeholder={target?.title ?? t('searchPlaceholder')}
                autoComplete="off"
                role="combobox"
                aria-expanded={picking}
                aria-autocomplete="list"
                disabled={saving}
                onFocus={() => setQuery((current) => current ?? '')}
                // A choice can leave the field focused, so a press opens the list again.
                onClick={() => setQuery((current) => current ?? '')}
                onChange={(event) => setQuery(event.target.value)}
                data-testid="meaning-editor-target"
              />
              {picking ? (
                // WebKit does not focus a pressed button, so the field's blur would close this list before the click lands.
                <ul role="listbox" aria-label={t('target')} data-testid="meaning-editor-target-matches" className="flex flex-col gap-px" onMouseDown={(event) => event.preventDefault()}>
                  {matches.map((match) => {
                    const candidate = candidateById.get(match.id);
                    return (
                      <li key={match.id} role="presentation">
                        <RowButton
                          role="option"
                          aria-selected={draft.targetId === match.id}
                          size="sm"
                          onClick={() => chooseTarget(match.id)}
                          data-testid="meaning-editor-target-option"
                        >
                          <OntologyMapKindGlyph kind={match.kind} size={11} />
                          <span className="min-w-0 truncate">{candidate?.title ?? match.slug}</span>
                          <span className="ml-auto min-w-0 max-w-[45%] shrink truncate text-label text-[color:var(--map-panel-text-quaternary)]">
                            {candidate?.domainTitle
                              ? t('targetWhere', { kind: t(`kindName.${match.kind}`), domain: candidate.domainTitle })
                              : t(`kindName.${match.kind}`)}
                          </span>
                        </RowButton>
                      </li>
                    );
                  })}
                  {matches.length === 0 ? (
                    <li className="px-2 py-1 text-label text-[color:var(--map-panel-text-quaternary)]">{t('targetNoMatch')}</li>
                  ) : null}
                </ul>
              ) : null}
            </div>
            <Textarea
              ref={whyRef}
              label={t(whyRequired ? 'whyRequired' : 'why')}
              className="w-full"
              rows={2}
              autoGrow
              maxRows={8}
              value={draft.why}
              disabled={saving}
              onChange={(event) => setDraft({ ...draft, why: event.target.value })}
              hint={
                whyRequired
                  ? t('whyDependsHint', { source: holder?.title ?? source.title, target: target?.title ?? t('thatOne') })
                  : t('whyHint')
              }
              data-testid="meaning-editor-why"
            />
            <OutsideChangeChoice
              hasClash={hasClash}
              isAside={draft.asideWhy !== undefined}
              onShowFile={() => writtenWhy && setDraft(withWords(draft, showFileText(wordsOf(draft), writtenWhy)))}
              onBackToMine={() => setDraft(withWords(draft, backToOwnWords(wordsOf(draft))))}
            />
          </div>
        ) : (
          <div
            ref={listScroll}
            data-testid="meaning-editor-relations"
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-[calc(var(--map-panel-pad)-8px)] py-2"
          >
            {groups.length === 0 ? (
              <p className="px-2 py-1.5 text-label text-[color:var(--map-panel-text-quaternary)]">{t('listEmpty')}</p>
            ) : null}
            {groups.map(({ heading, rows }) => (
              <section key={heading} aria-labelledby={`${listId}-${heading}`} className="pb-2">
                <h3 id={`${listId}-${heading}`} className="px-2 py-1.5 text-label leading-label text-[color:var(--map-panel-text-tertiary)]">
                  {t(heading, { count: rows.length })}
                </h3>
                <ul className="flex flex-col gap-px">
                  {rows.map((row) => (
                    <li key={rowKey(row)}>
                      <RowButton
                        size="md"
                        title={row.why ?? undefined}
                        onClick={() => openRow(row)}
                        data-relation-key={rowKey(row)}
                        data-testid="meaning-editor-relation-row"
                        data-direction={row.direction}
                        data-relation={row.relation}
                      >
                        <span className="flex min-w-0 flex-1 whitespace-pre text-[color:var(--map-panel-text-tertiary)]">
                          {sentenceOf(row, NAME_MARK).split(NAME_MARK).map((words, index) => (
                            <Fragment key={index}>
                              {index > 0 ? <span className="min-w-0 truncate text-[color:var(--map-panel-text-primary)]">{row.otherTitle}</span> : null}
                              {words ? <span className="shrink-0">{words}</span> : null}
                            </Fragment>
                          ))}
                        </span>
                        {kept[rowKey(row)] ? (
                          <span className="shrink-0 text-label text-[color:var(--map-panel-text-tertiary)]">{t('unsaved')}</span>
                        ) : null}
                      </RowButton>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}

        {error ? (
          <p role="alert" className="shrink-0 px-[var(--map-panel-pad)] pb-2 text-body text-[color:var(--color-status-danger)]">
            {error}
          </p>
        ) : null}

        <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-[color:var(--map-panel-divider)] px-[var(--map-panel-pad)] py-3">
          {draft ? (
            <>
              {canApply ? null : (
                <p data-testid="meaning-editor-next" className="basis-full text-label leading-label text-[color:var(--map-panel-text-tertiary)]">
                  {t(target ? 'nextWhy' : 'nextTarget')}
                </p>
              )}
              {draft.from ? (
                <Button variant="outline" size="md" className="mr-auto" onClick={remove} disabled={saving} data-testid="meaning-editor-remove">
                  {t('remove')}
                </Button>
              ) : null}
              <Button variant="ghost" onClick={() => leaveDraft('dropped')} disabled={saving} data-testid="meaning-editor-cancel">
                {t('cancel')}
              </Button>
              <Button variant="primary" data-testid="meaning-editor-apply" onClick={apply} busy={saving} busyLabel={t('saving')} disabled={!canApply}>
                {applyLabel}
              </Button>
            </>
          ) : (
            <Button ref={addRef} variant="outline" onClick={startAdd} disabled={saving} data-testid="meaning-editor-add">
              <Plus size={ICON_SIZE.sm} aria-hidden />
              {t('add')}
            </Button>
          )}
        </footer>
      </section>
    </Surface>
  );
}
