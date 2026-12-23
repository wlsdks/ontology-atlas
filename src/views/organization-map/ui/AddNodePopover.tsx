import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { useRovingRadioGroup } from '@/shared/lib/keyboard/use-roving-radio-group';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { Button, controlClass, Surface } from '@/shared/ui';
import { Input } from '@/shared/ui/fields/input';
import { transientSurface } from '@/shared/ui/surfaces/transient-surface';
import { TypeGlyphSvg, type OrganizationMapDocument, type OrganizationMapDocumentType } from '@/widgets/organization-map';

import type { HandRefusal } from '../model/hand-refusal';
import { DOCUMENT_TYPES } from '../model/relation-options';
import { HandRefusalText } from './HandRefusalText';

/** The gap between the pressed place and the form, and between the form and the map's edges. */
const GAP_PX = 12;

/** What was typed so far: the kind belongs to the name, so a seat is never written for a typed team. */
interface NodeDraft {
  type: OrganizationMapDocumentType;
  title: string;
}

const holdsWords = (draft: NodeDraft) => draft.title.trim() !== '';

/**
 * The compact form a new node is made in, at the pressed place (or the middle of the map): the
 * seven types as tiles, a name, Enter. Nothing is written until Enter or Add; Escape and a press
 * outside close it, the focus goes back where it was, and a name typed so far stands, with the kind
 * chosen for it, when it opens again.
 */
export function AddNodePopover({
  at,
  folder,
  defaultType,
  onSubmit,
  onClose,
  onShowTaken,
  documentOf,
}: {
  /** Pixels from the map's top left; `null` centres the form on the map. */
  at: { x: number; y: number } | null;
  /** The folder whose half-typed name is kept. */
  folder: string | null;
  defaultType: OrganizationMapDocumentType;
  /** Writes the node; a refusal keeps the form open with what was typed. */
  onSubmit: (type: OrganizationMapDocumentType, title: string) => Promise<HandRefusal | null>;
  onClose: () => void;
  onShowTaken: (slug: string) => void;
  documentOf: (slug: string) => OrganizationMapDocument | null;
}) {
  const t = useTranslations('organization');
  const tForm = useTranslations('settings.projectForm.actions');
  const [kept, keep] = useArrivalMemory<NodeDraft>(folder === null ? null : `${folder}:organization-add-node`, { type: defaultType, title: '' }, holdsWords);
  const { title } = kept;
  // A kind tried with no name typed decides nothing about the next opening, which names its own.
  const [type, chooseType] = useState(holdsWords(kept) ? kept.type : defaultType);
  const setType = (next: OrganizationMapDocumentType) => {
    chooseType(next);
    keep({ type: next, title });
  };
  const setTitle = (next: string) => keep({ type, title: next });
  const [saving, setSaving] = useState(false);
  const [refusal, setRefusal] = useState<HandRefusal | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const kindLineId = useId();
  const group = useRovingRadioGroup({ value: type, values: DOCUMENT_TYPES, onChange: setType });

  // Placed once its size is known: below the pressed place, above it when there is no room, and
  // inside the map's edges either way.
  useLayoutEffect(() => {
    const box = boxRef.current;
    const stage = box?.offsetParent;
    if (!box || !(stage instanceof HTMLElement)) return;
    const width = box.offsetWidth;
    const height = box.offsetHeight;
    const clamp = (value: number, max: number) => Math.max(GAP_PX, Math.min(value, max - GAP_PX));
    if (!at) {
      setPlace({ left: clamp((stage.clientWidth - width) / 2, stage.clientWidth - width), top: clamp((stage.clientHeight - height) / 2, stage.clientHeight - height) });
      return;
    }
    const below = at.y + GAP_PX;
    const top = below + height + GAP_PX <= stage.clientHeight ? below : at.y - GAP_PX - height;
    setPlace({ left: clamp(at.x - width / 2, stage.clientWidth - width), top: clamp(top, stage.clientHeight - height) });
  }, [at]);

  // The name takes the focus once the form is placed: until then it is hidden, and a hidden field
  // refuses the focus, which left the first keystroke going nowhere.
  const placed = place !== null;
  useLayoutEffect(() => {
    if (placed) inputRef.current?.focus({ preventScroll: true });
  }, [placed]);

  // A press anywhere outside puts the form away; nothing is written.
  useEffect(() => {
    const onDown = (event: PointerEvent) => {
      if (event.target instanceof Node && boxRef.current?.contains(event.target)) return;
      onClose();
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [onClose]);

  const save = async () => {
    if (saving) return;
    if (title.trim() === '') {
      inputRef.current?.focus({ preventScroll: true });
      return;
    }
    setSaving(true);
    setRefusal(null);
    try {
      const refused = await onSubmit(type, title.trim());
      if (refused) setRefusal(refused);
      else setTitle('');
    } finally {
      setSaving(false);
    }
  };

  // A pointer press on a kind leaves the hand free to type the name; the keyboard keeps its arrows.
  const focusNameAfterPress = (event: MouseEvent) => {
    if (event.detail > 0) inputRef.current?.focus({ preventScroll: true });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose();
    } else if (event.key === 'Enter' && event.target === inputRef.current && !isImeComposing(event)) {
      event.preventDefault();
      void save();
    }
  };

  const refusalText = refusal ? (
    <HandRefusalText refusal={refusal} taken={refusal.taken ? documentOf(refusal.taken) : null} onShowTaken={onShowTaken} />
  ) : null;

  return (
    <div
      ref={boxRef}
      onKeyDown={onKeyDown}
      style={{ left: place?.left ?? 0, top: place?.top ?? 0, visibility: place ? undefined : 'hidden' }}
      className="absolute z-30 w-[min(30rem,calc(100%-1.5rem))]"
    >
    <Surface
      open
      as="section"
      motion="chrome"
      origin={at ? 'top center' : 'center'}
      {...transientSurface('anchored')}
      aria-label={t('map.hand.newNode')}
      data-testid="organization-map-add-node"
      className="flex flex-col gap-3 rounded-panel border border-[color:var(--color-border-soft)] bg-[color:var(--color-elevated)] p-3 shadow-[var(--shadow-elevation-2)]"
    >
      <div {...group.groupProps} aria-label={t('map.hand.typeLabel')} aria-describedby={kindLineId} onClick={focusNameAfterPress} className="grid grid-cols-4 gap-1">
        {DOCUMENT_TYPES.map((choice, index) => (
          <button
            key={choice}
            type="button"
            {...group.itemProps(index)}
            data-testid="organization-map-add-node-type"
            data-type={choice}
            className={cn(controlClass({ shape: 'tile', size: 'sm', active: choice === type, hoverSurface: 'lift', hoverInk: 'strong' }), 'min-w-0')}
          >
            <TypeGlyphSvg type={choice} size={16} />
            <span className="w-full truncate">{t(`types.${choice}`)}</span>
          </button>
        ))}
      </div>
      <p id={kindLineId} data-testid="organization-map-add-node-kind" className="min-h-[2lh] px-1 text-label leading-label text-[color:var(--color-text-tertiary)]">
        {t(`map.hand.kinds.${type}`)}
      </p>
      <div className="flex items-start gap-2">
        <Input
          ref={inputRef}
          aria-label={t('map.hand.nameLabel')}
          placeholder={t('map.hand.namePlaceholder')}
          value={title}
          maxLength={400}
          onChange={(event) => {
            setTitle(event.target.value);
            if (refusal?.field === 'title') setRefusal(null);
          }}
          error={refusal && refusal.field !== 'general' ? refusalText : undefined}
          className="min-w-0 flex-1"
          data-testid="organization-map-add-node-title"
        />
        <Button
          type="button"
          size="sm"
          busy={saving}
          busyLabel={tForm('saving')}
          disabled={title.trim() === ''}
          onClick={() => void save()}
          data-testid="organization-map-add-node-save"
          className="shrink-0"
        >
          {t('map.hand.add')}
        </Button>
      </div>
      {refusal && refusal.field === 'general' ? <div role="alert" className="text-label leading-label text-[color:var(--color-danger-text)]">{refusalText}</div> : null}
    </Surface>
    </div>
  );
}
