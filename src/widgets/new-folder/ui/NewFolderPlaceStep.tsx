import { useEffect, useId, useState, type FormEvent, type KeyboardEvent } from 'react';
import { FolderOpen, House } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { useRovingRadioGroup } from '@/shared/lib/keyboard/use-roving-radio-group';
import { controlClass } from '@/shared/ui/control-class';
import { Button } from '@/shared/ui/controls/button';
import { Input } from '@/shared/ui/fields/input';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { DEFAULT_FOLDER_NAME, folderNameProblem, HOME_PARENT_LABEL } from '../model/folder-name';
import { folderPreviewRows, writtenPreviewPaths } from '../model/folder-preview';
import type { NewFolderFlow, NewFolderHolds, NewFolderPlace, NewFolderPlacedKind } from '../model/use-new-folder';

const HOLDS: readonly NewFolderHolds[] = ['map', 'wiki', 'both'];
const HOLDS_COPY = {
  map: { title: 'holdsMapTitle', body: 'holdsMapBody' },
  wiki: { title: 'holdsWikiTitle', body: 'holdsWikiBody' },
  both: { title: 'holdsBothTitle', body: 'holdsBothBody' },
} as const;
const PLACES: readonly NewFolderPlace[] = ['home', 'choose'];
const PLACE_ROW = {
  home: { Icon: House, testId: 'first-run-just-start' },
  choose: { Icon: FolderOpen, testId: 'first-run-create' },
} as const;

function applePlatform(): boolean {
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent);
}

/**
 * FDE's and Empty's creation step: one sentence on what is made, the files it writes (unless the
 * host draws them beside the step), its name (prefilled) and its place (the home folder, or an
 * empty folder picked, which keeps its own name), and Create, which Enter in the name or ⌘↩
 * anywhere presses. Nothing is written before.
 */
export function NewFolderPlaceStep({
  kind,
  flow,
  onCommit,
  onNameChange,
  onHoldsChange,
  showPreview,
}: {
  kind: NewFolderPlacedKind;
  flow: NewFolderFlow;
  onCommit?: () => void;
  /** The name as typed, for a host that draws the folder elsewhere too. */
  onNameChange?: (name: string) => void;
  /** What an empty folder will hold, for a host that draws the folder elsewhere too. */
  onHoldsChange?: (holds: NewFolderHolds) => void;
  showPreview: boolean;
}) {
  const t = useTranslations('vaultSwitch.new');
  const [holds, setHolds] = useState<NewFolderHolds>('map');
  const [place, setPlace] = useState<NewFolderPlace>('home');
  const [name, setName] = useState(DEFAULT_FOLDER_NAME[kind]);
  const holdsLabelId = useId();
  const placeLabelId = useId();
  const previewLabelId = useId();
  const busy = flow.busy;
  const problem = place === 'home' ? folderNameProblem(name) : null;
  const radio = useRovingRadioGroup({ value: place, values: PLACES, onChange: setPlace, busy });

  useEffect(() => {
    onNameChange?.(name);
  }, [name, onNameChange]);
  useEffect(() => {
    onHoldsChange?.(holds);
  }, [holds, onHoldsChange]);

  const create = () => {
    if (busy || problem) return;
    onCommit?.();
    flow.create(kind, holds, place, name);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    create();
  };
  /* ⌘↩ presses Create from any control of the step; a composing IME keeps its Enter. */
  const pressCreateKey = (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.key !== 'Enter' || isImeComposing(event) || !(event.metaKey || event.ctrlKey)) return;
    event.preventDefault();
    create();
  };
  const holdNameEnter = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' && isImeComposing(event)) event.preventDefault();
  };

  const createLabel = flow.homeBusy ? t('homeBusy') : flow.scaffolding ? t('scaffolding') : place === 'choose' ? t('createChooseAction') : t('createAction');
  const rootName = place === 'home' ? `${name.trim() || DEFAULT_FOLDER_NAME[kind]}/` : t('previewPickedRoot');

  return (
    <form className="grid gap-4" onSubmit={submit} onKeyDown={pressCreateKey} noValidate data-testid="new-folder-place">
      <p className="break-keep px-1 text-body text-[color:var(--color-text-tertiary)]" data-testid="new-folder-what">
        {kind === 'organization' ? t('whatOrganization') : t('whatEmpty')}
      </p>

      {kind === 'empty' ? (
        <div className="grid gap-1.5">
          <p id={holdsLabelId} className="px-1 text-label text-[color:var(--color-text-tertiary)]">
            {t('holdsLabel')}
          </p>
          <SegmentedControl
            labelledBy={holdsLabelId}
            value={holds}
            onChange={setHolds}
            busy={busy}
            className="justify-self-start"
            options={HOLDS.map((value) => ({ value, label: t(HOLDS_COPY[value].title), testId: `first-run-shape-${value}` }))}
          />
          <p className="px-1 text-label text-[color:var(--color-text-tertiary)]" data-testid="first-run-shape-hint">
            {t(HOLDS_COPY[holds].body)}
          </p>
        </div>
      ) : null}

      {showPreview ? (
        <section aria-labelledby={previewLabelId} className="grid gap-1.5" data-testid="new-folder-preview">
          <p id={previewLabelId} className="px-1 text-label text-[color:var(--color-text-tertiary)]">
            {t('previewLabel')}
          </p>
          <div className="grid gap-1 rounded-chip border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)] px-3 py-2.5">
            <p className="truncate font-mono text-label text-[color:var(--color-text-primary)]" data-testid="new-folder-preview-root">
              {rootName}
            </p>
            <ul className="flex list-none flex-wrap gap-x-3 gap-y-0.5 p-0 pl-4">
              {writtenPreviewPaths(folderPreviewRows(kind, holds)).map((path) => (
                <li key={path} className="font-mono text-label text-[color:var(--color-text-secondary)]">{path}</li>
              ))}
            </ul>
          </div>
        </section>
      ) : null}

      <Input
        label={t('nameLabel')}
        value={name}
        onChange={(event) => setName(event.target.value)}
        onKeyDown={holdNameEnter}
        disabled={place === 'choose' || busy}
        spellCheck={false}
        autoComplete="off"
        data-testid="new-folder-name"
        hint={place === 'choose' ? t('nameKeptHint') : undefined}
        error={problem ? t(`nameProblem.${problem}`) : undefined}
      />

      <div className="grid gap-1.5">
        <p id={placeLabelId} className="px-1 text-label text-[color:var(--color-text-tertiary)]">
          {t('whereLabel')}
        </p>
        <div {...radio.groupProps} aria-labelledby={placeLabelId} className="grid auto-rows-fr gap-1.5">
          {PLACES.map((value, index) => {
            const { Icon, testId } = PLACE_ROW[value];
            const checked = value === place;
            return (
              <button
                key={value}
                type="button"
                {...radio.itemProps(index)}
                data-testid={testId}
                className={controlClass({
                  shape: 'row',
                  className: cn(
                    'grid h-full grid-cols-[28px_minmax(0,1fr)_16px] items-center gap-3 border px-3 py-2 text-left',
                    checked
                      ? 'border-[color:var(--color-text-quaternary)] bg-[color:var(--color-overlay-2)]'
                      : 'border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)] hover:border-[color:var(--color-border-strong)]',
                  ),
                })}
              >
                <span className="grid size-7 place-items-center rounded-chip border border-[color:var(--color-divider)] bg-[color:var(--color-elevated)] text-[color:var(--color-text-tertiary)]">
                  <Icon size={ICON_SIZE.sm} aria-hidden />
                </span>
                <span className="grid min-w-0">
                  <span className="truncate text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
                    {value === 'home' ? t('homeTitle') : t('chooseTitle')}
                  </span>
                  <span className={cn('truncate text-label text-[color:var(--color-text-tertiary)]', value === 'home' && 'font-mono')}>
                    {value === 'home' ? `${HOME_PARENT_LABEL}/${name.trim()}` : t('chooseBody')}
                  </span>
                </span>
                <span
                  aria-hidden
                  className={cn(
                    'grid size-4 place-items-center rounded-full border',
                    checked ? 'border-[color:var(--color-text-primary)]' : 'border-[color:var(--color-border-strong)]',
                  )}
                >
                  {checked ? <span className="size-2 rounded-full bg-[color:var(--color-text-primary)]" /> : null}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <Button type="submit" disabled={busy || problem !== null} data-testid="new-folder-create" className="w-full justify-center gap-2">
        {createLabel}
        <kbd className="inline-grid h-5 min-w-5 place-items-center rounded-micro border border-[color:var(--color-text-on-accent)] px-1 font-mono text-caption leading-caption opacity-70">
          {applePlatform() ? '⌘↩' : 'Ctrl ↩'}
        </kbd>
      </Button>
    </form>
  );
}
