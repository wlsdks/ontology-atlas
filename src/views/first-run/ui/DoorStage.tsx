import { useMemo, useState } from 'react';
import { useTranslations } from 'use-intl';

import type { LocalFsHandleRecord } from '@/entities/local-fs-handle';
import { displayFolderPath, recentVaultRowKey } from '@/features/vault-switch';
import { computeEditAge } from '@/shared/lib/edit-provenance/edit-age';
import { MAP_SUMMARY_KINDS, readVaultMapSummary, type MapSummaryKind } from '@/shared/lib/vault-folder/map-summary/map-summary';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import { FolderMapStage } from '@/shared/ui/marks/folder-map-stage/folder-map-stage';
import { KindExampleStage, type KindExampleFile } from '@/shared/ui/marks/folder-map-stage/kind-example-stage';
import { SourceExampleStage, type SourceExampleLine } from '@/shared/ui/marks/folder-map-stage/source-example-stage';
import { StageKindMark } from '@/shared/ui/marks/folder-map-stage/stage-kind-mark';
import { ORGANIZATION_GLYPH_TYPES, OrganizationTypeGlyph } from '@/shared/ui/marks/organization-type-glyph';

const EXAMPLE_PROJECT = 'shop';
const EXAMPLE_ELEMENT = 'refund-handler';
const EXAMPLE_ELEMENT_PATH = 'src/refund.ts';
/** The types the organization example leads to, in the order its sentences stand. */
const EXAMPLE_RECORD_TYPES = ['decision', 'commitment', 'system'] as const;
/** Which example a true first run shows: how files become a map, or how sources become an organization's record. */
export type DoorExample = 'map' | 'organization';

function KindLegend({ counts }: { counts: Record<MapSummaryKind, number> | null }) {
  const tKinds = useTranslations('kinds');
  const t = useTranslations('firstRun.stage');
  return (
    <ul aria-label={t('legend')} data-testid="door-stage-legend" className="flex list-none flex-wrap items-center gap-x-4 gap-y-1 p-0">
      {MAP_SUMMARY_KINDS.map((kind) => (
        <li key={kind} data-kind={kind} className="flex items-center gap-1.5 text-label text-[color:var(--color-text-tertiary)]">
          <StageKindMark kind={kind} />
          {tKinds(kind)}
          {counts ? <b className="font-mono font-[var(--font-weight-emphasis)] tabular-nums text-[color:var(--color-text-secondary)]">{counts[kind]}</b> : null}
        </li>
      ))}
    </ul>
  );
}

/**
 * The door's right half: the active recent folder's last map, or on a true first run the example
 * of how a file's `kind:` becomes a shape. The caption names what is drawn; the legend counts it.
 */
export function DoorStage({ firstRun, example = 'map', record }: { firstRun: boolean; example?: DoorExample; record: LocalFsHandleRecord | null }) {
  const t = useTranslations('firstRun');
  const tSwitch = useTranslations('vaultSwitch');
  const tKinds = useTranslations('kinds');
  const tTypes = useTranslations('organization.types');
  const [nowMs] = useState(() => Date.now());
  const picture = useMemo(() => (record ? readVaultMapSummary(record.mapSummary) : null), [record]);

  const plate = (
    <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(var(--door-stage-grid-dot)_1px,transparent_1px)] [background-size:16px_16px] [mask-image:radial-gradient(closest-side,black_55%,transparent)]" />
  );

  if (firstRun && example === 'organization') {
    const lines: SourceExampleLine[] = EXAMPLE_RECORD_TYPES.map((type) => ({
      type,
      typeLabel: tTypes(type),
      file: t(`organizationExample.${type}.file`),
      quote: t(`organizationExample.${type}.quote`),
      said: t(`organizationExample.${type}.said`),
    }));
    return (
      <section data-testid="door-stage" data-stage-state="example" data-stage-example="organization" aria-labelledby="door-stage-title" className="relative isolate flex min-h-0 min-w-0 flex-1 flex-col bg-[color:var(--door-stage-surface)] px-8 pb-7 pt-16">
        {plate}
        <header className="flex items-start justify-between gap-4">
          <div className="grid gap-0.5">
            <h2 id="door-stage-title" className="text-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{t('organizationExample.title')}</h2>
            <p className="text-label text-[color:var(--color-text-quaternary)]">{t('organizationExample.body')}</p>
          </div>
          <span className="rounded-micro border border-[color:var(--color-divider)] px-1.5 font-mono text-caption leading-caption text-[color:var(--color-text-quaternary)]">{t('example.badge')}</span>
        </header>
        <div className="flex min-h-0 flex-1 items-center justify-center py-6">
          <SourceExampleStage lines={lines} />
        </div>
        <ul aria-label={t('organizationExample.legend')} data-testid="door-stage-legend" className="flex list-none flex-wrap items-center gap-x-4 gap-y-1 p-0">
          {ORGANIZATION_GLYPH_TYPES.map((type) => (
            <li key={type} data-type={type} className="flex items-center gap-1.5 text-label text-[color:var(--color-text-tertiary)]">
              <OrganizationTypeGlyph type={type} size={14} />
              {tTypes(type)}
            </li>
          ))}
        </ul>
      </section>
    );
  }

  if (firstRun) {
    /* Example names: the project and the element are identifiers, so only the two concepts are translated. */
    const domain = t('example.domainName');
    const capability = t('example.capabilityName');
    const files: KindExampleFile[] = [
      { name: `${EXAMPLE_PROJECT}.md`, lines: [['kind', 'project'], ['domains', `[${domain}]`]] },
      { name: `${domain}.md`, lines: [['kind', 'domain'], ['capabilities', `[${capability}]`]] },
      { name: `${capability}.md`, lines: [['kind', 'capability'], ['elements', `[${EXAMPLE_ELEMENT}]`]] },
      { name: `${EXAMPLE_ELEMENT}.md`, lines: [['kind', 'element'], ['path', EXAMPLE_ELEMENT_PATH]] },
    ];
    const kindLabels = Object.fromEntries(MAP_SUMMARY_KINDS.map((kind) => [kind, tKinds(kind)])) as Record<MapSummaryKind, string>;
    return (
      <section data-testid="door-stage" data-stage-state="example" aria-labelledby="door-stage-title" className="relative isolate flex min-h-0 min-w-0 flex-1 flex-col bg-[color:var(--door-stage-surface)] px-8 pb-7 pt-16">
        {plate}
        <header className="flex items-start justify-between gap-4">
          <div className="grid gap-0.5">
            <h2 id="door-stage-title" className="text-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{t('example.title')}</h2>
            <p className="font-mono text-label text-[color:var(--color-text-quaternary)]">{t('example.body')}</p>
          </div>
          <span className="rounded-micro border border-[color:var(--color-divider)] px-1.5 font-mono text-caption leading-caption text-[color:var(--color-text-quaternary)]">{t('example.badge')}</span>
        </header>
        <div className="flex min-h-0 flex-1 items-center justify-center py-6">
          <KindExampleStage files={files} kindLabels={kindLabels} />
        </div>
        <KindLegend counts={null} />
      </section>
    );
  }

  /* Folders are known but no row is active yet (their reachability is still asked, or all are gone): the bare plate. */
  if (!record) {
    return (
      <section data-testid="door-stage" data-stage-state="waiting" aria-label={t('stage.tip')} className="relative isolate flex min-h-0 min-w-0 flex-1 flex-col bg-[color:var(--door-stage-surface)]">
        {plate}
      </section>
    );
  }

  const key = recentVaultRowKey(record);
  /* Dated only when there is a picture: a record without one has no last map to date. */
  const counted = picture && typeof record.countedAt === 'number' ? computeEditAge(record.countedAt, nowMs) : null;
  const facts = [
    record.desktopRootPath ? displayFolderPath(record.desktopRootPath) : null,
    counted ? t('stage.lastMap', { when: tSwitch(`age.${counted.key}`, { count: counted.count }) }) : null,
  ].filter(Boolean).join(' · ');
  return (
    <section data-testid="door-stage" data-stage-state={picture ? 'map' : 'placeholder'} data-stage-folder={key} aria-labelledby="door-stage-title" className="relative isolate flex min-h-0 min-w-0 flex-1 flex-col bg-[color:var(--door-stage-surface)]">
      {plate}
      {/* Between the caption and the legend, so no concept is drawn under either. */}
      <div className="absolute inset-x-8 bottom-16 top-28">
        <FolderMapStage mapKey={key} summary={record.mapSummary} />
      </div>
      <header className="relative grid gap-0.5 px-8 pt-16">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="text-[color:var(--color-text-secondary)]">
            <AtlasIcon name={record.folderKind === 'fde' ? 'organization' : record.folderKind === 'code' ? 'code' : 'folder'} size={16} />
          </span>
          <h2 id="door-stage-title" className="truncate text-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{record.name}</h2>
          {record.folderKind ? (
            <span className="shrink-0 rounded-micro border border-[color:var(--color-border-strong)] px-1.5 text-label leading-label text-[color:var(--color-text-tertiary)]">{tSwitch(`kind.${record.folderKind}`)}</span>
          ) : null}
        </div>
        {facts ? <p className="truncate font-mono text-label text-[color:var(--color-text-quaternary)]">{facts}</p> : null}
      </header>
      <footer className="relative mt-auto flex flex-wrap items-end justify-between gap-x-6 gap-y-2 px-8 pb-7">
        <div className="grid gap-1">
          {picture ? null : <p className="text-label text-[color:var(--color-text-quaternary)]">{t('stage.noPicture')}</p>}
          <KindLegend counts={picture?.counts ?? null} />
        </div>
        <p className="text-label text-[color:var(--color-text-quaternary)]">{t('stage.tip')}</p>
      </footer>
    </section>
  );
}
