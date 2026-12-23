import { useId, type ChangeEvent } from 'react';
import { Check } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { MAX_RECHECK_LIMIT } from '@/entities/library-round';
import { CadencePicker } from '@/shared/ui/cadence-picker';
import { fieldLabel } from '@/shared/ui/control-class';
import { Input } from '@/shared/ui/fields/input';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { Chip, RowButton } from '@/shared/ui';

import {
  SLOT_BLOCKS,
  blockWordsOf,
  recheckLimitOf,
  settingsTimeValid,
  type AutomationSettings,
  type ChainBlock,
  type ChainSlot,
  type DoBlock,
} from '../model/automation-chain';
import { newRoundId } from '../model/round-draft';
import { capitalize, serviceExample, serviceLabel } from '../model/round-presentation';
import type { UsableServices } from '../model/usable-services';
import { AutomationBlockGlyph } from './AutomationBlockGlyph';
import { foldersToChoose, holdsSavedAnswers, useFolderLabel } from './use-folder-label';
import styles from './automation-builder.module.css';

/** Why the list of services is empty, with the next step. */
const NO_SERVICE_WORDS = {
  reading: 'sheet.servicesReading',
  unread: 'sheet.servicesUnread',
  none: 'sheet.addNoConnector',
  waiting: 'sheet.servicesWaiting',
  off: 'sheet.servicesOff',
} as const satisfies Record<Exclude<UsableServices['kind'], 'usable'>, string>;

export type InsetView = { slot: ChainSlot; mode: 'palette' | 'settings' };

/** At the column's right inset: a slot's blocks to pick from, or the placed block's settings. */
export function AutomationBlockInset({ view, block, step, settings, usable, folders, onPick, onChangeBlock, onSettings }: {
  view: InsetView;
  block: ChainBlock;
  step: DoBlock;
  settings: AutomationSettings;
  usable: UsableServices;
  folders: readonly string[];
  onPick: (block: ChainBlock) => void;
  onChangeBlock: () => void;
  onSettings: (change: Partial<AutomationSettings>) => void;
}) {
  const t = useTranslations('automations.builder');
  const headingId = useId();
  const showSettings = view.mode === 'settings';
  return (
    <aside aria-labelledby={headingId} data-testid="automation-inset" data-inset={showSettings ? 'settings' : 'palette'} data-slot={view.slot}
      className={styles.inset}>
      <div key={`${view.slot}:${showSettings ? block : 'palette'}`} className="motion-swap-in flex min-w-0 flex-col gap-3">
        {showSettings ? (
          <>
            <div className="flex min-w-0 items-start gap-2.5">
              <AutomationBlockGlyph block={block} />
              <div className="min-w-0 flex-1">
                <h3 id={headingId} className="text-body leading-body font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)] break-keep">{t(`block.${blockWordsOf(block, step)}.name`)}</h3>
                <p className="mt-0.5 text-body leading-body text-[color:var(--color-text-tertiary)] break-keep">{t(`block.${blockWordsOf(block, step)}.hint`)}</p>
              </div>
            </div>
            <BlockSettings block={block} settings={settings} usable={usable} folders={folders} onSettings={onSettings} />
            <Chip size="md" tone="secondary" hoverSurface="lift" onClick={onChangeBlock} data-testid="automation-change-block" className="self-start">
              {t('changeBlock')}
            </Chip>
          </>
        ) : (
          <>
            <h3 id={headingId} className="text-body leading-body font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
              {t('paletteTitle', { slot: t(`slot.${view.slot}`) })}
            </h3>
            <ul className="flex flex-col gap-1" data-testid="automation-palette">
              {SLOT_BLOCKS[view.slot].map((candidate) => (
                <li key={candidate}>
                  <RowButton size="md" active={candidate === block} aria-pressed={candidate === block} hoverSurface="lift"
                    data-testid={`automation-pick-${candidate}`} onClick={() => onPick(candidate)} className="items-start gap-2.5">
                    <AutomationBlockGlyph block={candidate} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-body leading-body text-[color:var(--color-text-primary)] break-keep">{t(`block.${blockWordsOf(candidate, step)}.name`)}</span>
                      <span className="mt-0.5 block text-label leading-label text-[color:var(--color-text-tertiary)] break-keep">{t(`block.${blockWordsOf(candidate, step)}.hint`)}</span>
                    </span>
                    {candidate === block ? <Check size={ICON_SIZE.sm} aria-hidden className="mt-1 flex-none" /> : null}
                  </RowButton>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </aside>
  );
}

function BlockSettings({ block, settings, usable, folders, onSettings }: {
  block: ChainBlock;
  settings: AutomationSettings;
  usable: UsableServices;
  folders: readonly string[];
  onSettings: (change: Partial<AutomationSettings>) => void;
}) {
  const t = useTranslations('automations');
  const rounds = useTranslations('library.rounds');
  const otherServicesId = useId();
  switch (block) {
    case 'schedule':
      return (
        <CadencePicker unit={settings.unit} onUnitChange={(unit) => onSettings({ unit })} minutes={settings.minutes}
          onMinutesChange={(minutes) => onSettings({ minutes })} daily={settings.time} weekdaysOnly={settings.weekdaysOnly}
          onDayChange={(next) => onSettings({ time: next.daily, weekdaysOnly: next.weekdaysOnly })} timeValid={settingsTimeValid(settings)}
          testId="automation-cadence"
          labels={{
            legend: t('cadence.label'),
            unitMinutes: rounds('picker.unitMinutes'),
            unitHours: rounds('picker.unitHours'),
            unitDay: rounds('picker.unitDay'),
            detent: (value) => String(value < 60 ? value : value / 60),
            valueText: (value) => value < 60 ? rounds('picker.valueMinutes', { count: value }) : rounds('picker.valueHours', { count: value / 60 }),
            railAria: rounds('picker.railAria'),
            daily: rounds('cadence.dailyChip'),
            weekdays: rounds('cadence.weekdaysChip'),
            time: t('cadence.time'),
            dayAria: rounds('picker.dayAria'),
            timeError: 'HH:MM',
          }} />
      );
    case 'checkSources':
      return <FolderList settings={settings} folders={folders} onSettings={onSettings} />;
    case 'importService': {
      const [first, ...others] = settings.services;
      const patchFirst = (change: { location?: string; query?: string }) => {
        if (first) onSettings({ services: [{ ...first, ...change }, ...settings.services.slice(1)] });
      };
      return (
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            {usable.kind === 'usable' ? <ul aria-label={t('builder.block.importService.name')} data-testid="automation-services" className="flex flex-col gap-0.5">
              {usable.services.map((connector) => {
                const picked = first?.connectorId === connector.id;
                return (
                  <li key={connector.id}>
                    <RowButton size="md" active={picked} aria-pressed={picked} hoverSurface="lift" data-connector={connector.name}
                      onClick={() => onSettings({ services: [
                        { key: first?.key ?? newRoundId(), connectorId: connector.id, connectorName: connector.name, location: first?.location ?? '', query: first?.query ?? '' },
                        ...settings.services.slice(1),
                      ] })}>
                      <span className="min-w-0 flex-1 truncate text-body leading-body">{capitalize(connector.name)}</span>
                      {picked ? <Check size={ICON_SIZE.sm} aria-hidden className="flex-none" /> : null}
                    </RowButton>
                  </li>
                );
              })}
            </ul> : <p data-testid="automation-no-services" data-why={usable.kind} className="text-body leading-body text-[color:var(--color-text-tertiary)]">
              {rounds(NO_SERVICE_WORDS[usable.kind], { names: 'services' in usable ? usable.services.map((service) => capitalize(service.name)).join(', ') : '' })}
            </p>}
          </div>
          {first ? (
            <>
              <Input label={rounds('sheet.where')} className="w-full" value={first.location} placeholder={rounds('sheet.wherePlaceholder')}
                onChange={(event: ChangeEvent<HTMLInputElement>) => patchFirst({ location: event.target.value })} data-testid="automation-service-location" />
              <Input label={rounds('sheet.query')} className="w-full" value={first.query} placeholder={rounds(`sheet.queryPlaceholder${serviceExample(first.connectorName)}`)}
                onChange={(event: ChangeEvent<HTMLInputElement>) => patchFirst({ query: event.target.value })} data-testid="automation-service-query" />
            </>
          ) : null}
          {others.length > 0 ? (
            <div className="flex flex-col gap-1">
              <p id={otherServicesId} className={fieldLabel()}>{t('builder.otherServices')}</p>
              <ul aria-labelledby={otherServicesId} data-testid="automation-other-services" className="flex flex-col gap-0.5">
                {others.map((service) => (
                  <li key={service.key} className="truncate px-2.5 py-1 text-body leading-body text-[color:var(--color-text-secondary)]">{serviceLabel(service)}</li>
                ))}
              </ul>
            </div>
          ) : null}
          <FolderList settings={settings} folders={folders} onSettings={onSettings} />
        </div>
      );
    }
    case 'recheckConcepts': {
      const valid = recheckLimitOf(settings) !== null;
      return (
        <Input label={t('recheck.sheet.limit')} className="w-full" type="number" inputMode="numeric" min={1} max={MAX_RECHECK_LIMIT}
          value={settings.recheckLimitText} onChange={(event: ChangeEvent<HTMLInputElement>) => onSettings({ recheckLimitText: event.target.value })}
          hint={valid ? t('recheck.sheet.limitHint') : undefined} error={valid ? undefined : t('recheck.sheet.limitHint')} data-testid="automation-recheck-limit" />
      );
    }
    case 'reviewOntology':
      return (
        <Input label={t('ontology.sheet.focus')} className="w-full" value={settings.focus} placeholder={t('ontology.sheet.focusPlaceholder')}
          hint={t('ontology.sheet.focusHint')} onChange={(event: ChangeEvent<HTMLInputElement>) => onSettings({ focus: event.target.value })}
          data-testid="automation-focus" />
      );
    default:
      return null;
  }
}

/** The folders a run reads; none chosen reads the whole ontology folder. */
function FolderList({ settings, folders, onSettings }: {
  settings: AutomationSettings;
  folders: readonly string[];
  onSettings: (change: Partial<AutomationSettings>) => void;
}) {
  const rounds = useTranslations('library.rounds');
  const labelOf = useFolderLabel();
  const offered = foldersToChoose(folders, settings.vaultPaths);
  const labelId = useId();
  const toggle = (folder: string) => onSettings({
    vaultPaths: settings.vaultPaths.includes(folder) ? settings.vaultPaths.filter((path) => path !== folder) : [...settings.vaultPaths, folder],
  });
  return (
    <div className="flex flex-col gap-1.5">
      <p id={labelId} className={fieldLabel()}>{rounds('sheet.chooseFolders')}</p>
      <ul aria-labelledby={labelId} data-testid="automation-folders" className="atlas-scroll-quiet flex max-h-64 flex-col gap-0.5 overflow-y-auto">
        <li>
          <RowButton size="md" active={settings.ownDocumentsOnly} aria-pressed={settings.ownDocumentsOnly} hoverSurface="lift"
            onClick={() => onSettings({ ownDocumentsOnly: !settings.ownDocumentsOnly })}>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-body leading-body">{rounds('sheet.placeOwn')}</span>
              <span className="block truncate text-label leading-label text-[color:var(--color-text-tertiary)]">{rounds('sheet.placeOwnDetail')}</span>
            </span>
            {settings.ownDocumentsOnly ? <Check size={ICON_SIZE.sm} aria-hidden className="flex-none" /> : null}
          </RowButton>
        </li>
        {offered.length === 0 ? (
          <li className="px-2.5 py-1.5 text-body leading-body text-[color:var(--color-text-tertiary)]">{rounds('sheet.noFolders')}</li>
        ) : offered.map((folder) => {
          const { name, path } = labelOf(folder);
          return <li key={folder}>
            <RowButton size="md" active={settings.vaultPaths.includes(folder)} aria-pressed={settings.vaultPaths.includes(folder)} hoverSurface="lift"
              data-folder={folder} onClick={() => toggle(folder)}>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-body leading-body">{name}</span>
                {holdsSavedAnswers(folder) ? <span className="block text-label leading-label text-[color:var(--color-text-tertiary)] break-keep">{rounds('sheet.placeAnswersNote')}</span>
                  : path ? <span className="block truncate text-label leading-label text-[color:var(--color-text-tertiary)]">{path}</span> : null}
              </span>
              {settings.vaultPaths.includes(folder) ? <Check size={ICON_SIZE.sm} aria-hidden className="flex-none" /> : null}
            </RowButton>
          </li>;
        })}
      </ul>
    </div>
  );
}
