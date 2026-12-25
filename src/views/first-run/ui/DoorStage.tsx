import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import type { LocalFsHandleRecord } from '@/entities/local-fs-handle';
import { countsOfFolder, folderCountsLabel, FolderPathLine, recentVaultRowKey } from '@/features/vault-switch';
import { compareText } from '@/shared/lib/locale-text/text-order';
import { computeEditAge } from '@/shared/lib/edit-provenance/edit-age';
import { MAP_SUMMARY_KINDS, readVaultMapSummary, type MapSummaryKind } from '@/shared/lib/vault-folder/map-summary';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import { ORGANIZATION_GLYPH_TYPES, OrganizationTypeGlyph } from '@/shared/ui/marks/organization-type-glyph';
import { folderPreviewRows, type NewFolderHolds } from '@/widgets/new-folder';

import type { DoorStarter } from './DoorStarterCards';
import { doorExample, exampleScene } from './stage/door-examples';
import { codeScene, emptyScene, organizationFolderScene, organizationFolderWords, organizationScene, placeholderScene, shownJobs, summaryScene, unreachedScene, vacantScene, type OrganizationFolderInput, type OrganizationNames, type PanelRowInput, type StarterNames } from './stage/door-scene';
import { StageKindMark } from './stage/StageKindMark';
import { DoorScene, type DoorSceneSpec } from './stage/DoorScene';
import { launchExample } from './stage/example-choice';

const ORGANIZATION_NAMES = ['customer', 'operations', 'operationsHead', 'orderClerk', 'orderLedger', 'orderIntake', 'lateOrders', 'weeklyCounts', 'shipFast'] as const;
const STARTER_NAMES = ['project', 'domain', 'capability', 'element'] as const;

/** A starter the stage plays: `run` counts presses, so pressing again plays it from the start. */
export interface DoorPreview {
  starter: DoorStarter;
  run: number;
  /** The name the creation step holds, written on the folder the picture unfolds. */
  rootName: string;
  /** What an empty folder holds, as the creation step has it. */
  holds: NewFolderHolds;
}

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

function TypeLegend() {
  const t = useTranslations('firstRun.preview');
  const tTypes = useTranslations('organization.types');
  return (
    <ul aria-label={t('typeLegend')} data-testid="door-stage-legend" className="flex list-none flex-wrap items-center gap-x-4 gap-y-1 p-0">
      {ORGANIZATION_GLYPH_TYPES.map((type) => (
        <li key={type} data-type={type} className="flex items-center gap-1.5 text-label text-[color:var(--color-text-tertiary)]">
          <OrganizationTypeGlyph type={type} size={14} />
          {tTypes(type)}
        </li>
      ))}
    </ul>
  );
}

type Compose = DoorSceneSpec['compose'];

/** What an organization folder's picture is drawn from; null for any other folder. */
function useOrganizationFolder(record: LocalFsHandleRecord | null): OrganizationFolderInput | null {
  const t = useTranslations('firstRun.stage');
  const isOrganization = record?.folderKind === 'fde';
  const jobCount = record?.taughtJobCount ?? null;
  const documentCount = record?.organizationDocumentCount ?? 0;
  const storedNames = record?.taughtJobNames;
  return useMemo(() => {
    if (!isOrganization) return null;
    const jobNames = storedNames ? storedNames.toSorted(compareText) : null;
    return {
      jobNames,
      jobCount,
      documentCount,
      words: {
        noJob: t('noJob'),
        noJobNext: t('noJobNext'),
        jobs: t('jobs', { count: jobCount ?? 0 }),
        moreJobs: t('moreJobs', { count: (jobCount ?? 0) - shownJobs(jobNames ?? [], jobCount ?? 0).length }),
        documents: t('documents'),
      },
    };
  }, [isOrganization, jobCount, documentCount, storedNames, t]);
}

/** The picture a starter's preview draws, from the rows its creation step would write; `previewNamesKey` holds the names its concepts carry on the map. */
function previewComposer(starter: DoorStarter | null, rows: readonly PanelRowInput[], previewNamesKey: string): Compose | null {
  const values = previewNamesKey.split('\u0000');
  const named = (keys: readonly string[]) => Object.fromEntries(keys.map((key, index) => [key, values[index]]));
  if (starter === 'code') return (width, height) => codeScene(width, height);
  if (starter === 'empty') {
    const names = named(STARTER_NAMES) as StarterNames;
    return (width, height) => emptyScene(rows, names, width, height);
  }
  if (starter !== 'organization') return null;
  const names = named(ORGANIZATION_NAMES) as unknown as OrganizationNames;
  return (width, height) => organizationScene(rows, names, width, height);
}

/** The creation step's folder as the stage's panel rows: the folder named as typed, each note in words. */
function usePreviewRows(starter: DoorStarter | null, rootName: string, holds: NewFolderHolds): PanelRowInput[] {
  const tNote = useTranslations('vaultSwitch.new.previewNote');
  return useMemo(
    () =>
      starter === 'organization' || starter === 'empty'
        ? folderPreviewRows(starter, holds).map((row) => ({
            id: row.path || 'root',
            text: row.depth === 0 ? rootName : row.name,
            depth: row.depth,
            icon: row.icon,
            written: row.written,
            note: row.note ? tNote(row.note) : null,
            holds: row.holds,
          }))
        : [],
    [starter, rootName, holds, tNote],
  );
}

const BADGE = 'shrink-0 rounded-micro border border-[color:var(--color-border-strong)] px-1.5 font-mono text-label leading-label text-[color:var(--color-text-tertiary)]';

/** The stage's frame: caption over the drawing, legend and tip under it, the drawing filling the rest. */
function StageFrame({
  state,
  attributes,
  header,
  footer,
  spec,
  labelledBy,
  ariaLabel,
}: {
  state: string;
  attributes?: Record<`data-${string}`, string | number | undefined>;
  header: ReactNode;
  footer: ReactNode;
  spec: DoorSceneSpec;
  labelledBy?: string;
  ariaLabel?: string;
}) {
  return (
    <section
      data-testid="door-stage"
      data-stage-state={state}
      {...attributes}
      aria-labelledby={labelledBy}
      aria-label={ariaLabel}
      className="relative isolate flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[color:var(--door-stage-surface)]"
    >
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(var(--door-stage-grid-dot)_1px,transparent_1px)] [background-size:16px_16px] [mask-image:radial-gradient(closest-side,black_70%,transparent)]" />
      {/* Between the caption and the legend, so no concept is drawn under either. */}
      <div className="absolute inset-x-8 bottom-20 top-32">
        <DoorScene spec={spec} />
      </div>
      <header className="relative flex items-start justify-between gap-4 px-8 pt-16">{header}</header>
      <footer className="relative mt-auto flex flex-wrap items-end justify-between gap-x-6 gap-y-2 px-8 pb-7">{footer}</footer>
    </section>
  );
}

/**
 * The door's right half, filled by what it draws: the active recent folder's last map, the
 * starter a person previews or is creating, or on a true first run an example map building
 * itself. The caption names what is drawn and says when it is an example; the legend counts it.
 */
export function DoorStage({ firstRun, record, unreached = false, preview }: { firstRun: boolean; record: LocalFsHandleRecord | null; unreached?: boolean; preview: DoorPreview | null }) {
  const t = useTranslations('firstRun');
  const tSwitch = useTranslations('vaultSwitch');
  const locale = useLocale();
  const [nowMs] = useState(() => Date.now());

  const [exampleId] = useState(launchExample);
  const example = doorExample(exampleId);
  const namesKey = [t(`examples.${exampleId}.project`), ...example.domainKeys.map((key) => t(`examples.${exampleId}.${key}`))].join('\u0000');
  const composeExample = useCallback(
    (width: number, height: number) => {
      const [project, ...domains] = namesKey.split('\u0000');
      return exampleScene(example, { project, domains }, width, height);
    },
    [example, namesKey],
  );
  const rootName = preview?.rootName ?? '';
  const starter = preview?.starter ?? null;
  const previewNamesKey = (starter === 'empty' ? STARTER_NAMES.map((key) => t(`preview.starterNames.${key}`)) : ORGANIZATION_NAMES.map((key) => t(`preview.names.${key}`))).join('\u0000');
  const previewRows = usePreviewRows(starter, rootName, preview?.holds ?? 'map');
  const composePreview = useMemo(() => previewComposer(starter, previewRows, previewNamesKey), [starter, previewRows, previewNamesKey]);

  const summary = record?.mapSummary;
  const picture = useMemo(() => (summary ? readVaultMapSummary(summary, locale) : null), [summary, locale]);
  const conceptCount = record?.conceptCount ?? null;
  const folderPath = record ? record.desktopRootPath ?? recentVaultRowKey(record) : null;
  /* A folder holding no concepts, or only its project, draws its hub and the places its domains will take. */
  const vacant = picture !== null && (picture.nodes.length === 0 || (picture.nodes.length === 1 && picture.nodes[0].kind === 'project'));
  const drawnConcepts = picture ? picture.nodes.length : null;
  const totalConcepts = picture ? MAP_SUMMARY_KINDS.reduce((sum, kind) => sum + picture.counts[kind], 0) : null;
  const unreachedNote = t('stage.unreached');
  const organizationFolder = useOrganizationFolder(unreached ? null : record);
  const spokenWords = useMemo(() => (organizationFolder ? organizationFolderWords(organizationFolder) : []), [organizationFolder]);
  const composeRecord = useMemo(
    (): Compose =>
      unreached
        ? (width, height) => unreachedScene(unreachedNote, width, height)
        : organizationFolder
          ? (width, height) => organizationFolderScene(organizationFolder, width, height)
          : vacant
            ? (width, height) => vacantScene(width, height)
            : picture
              ? (width, height) => summaryScene(picture, width, height)
              : (width, height) => placeholderScene(conceptCount, width, height, folderPath),
    [unreached, unreachedNote, organizationFolder, picture, vacant, conceptCount, folderPath],
  );

  if (preview && composePreview) {
    return (
      <StageFrame
        state="preview"
        attributes={{ 'data-stage-preview': preview.starter, 'data-stage-run': preview.run }}
        labelledBy="door-stage-title"
        /* The creation step replaces the door's pane in one frame; its picture cuts in two frames later, with no crossfade. */
        spec={{ key: `preview:${preview.starter}:${preview.run}`, compose: composePreview, cut: true }}
        header={
          <>
            <div className="grid gap-0.5">
              <div className="flex items-center gap-2.5">
                <h2 id="door-stage-title" className="text-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
                  {t(`preview.${preview.starter}.title`)}
                </h2>
                <span className={BADGE}>{t('example.badge')}</span>
              </div>
              <p className="break-keep text-label text-[color:var(--color-text-tertiary)]">{t(`preview.${preview.starter}.body`)}</p>
            </div>
          </>
        }
        footer={preview.starter === 'organization' ? <TypeLegend /> : <KindLegend counts={null} />}
      />
    );
  }

  if (firstRun || !record) {
    return (
      <StageFrame
        state={firstRun ? 'example' : 'waiting'}
        attributes={{ 'data-example-id': exampleId }}
        labelledBy="door-stage-title"
        spec={{ key: `example:${exampleId}`, compose: composeExample }}
        header={
          <>
            <div className="grid gap-0.5">
              <div className="flex items-center gap-2.5">
                <h2 id="door-stage-title" className="text-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{t('example.title')}</h2>
                <span className={BADGE}>{t('example.badge')}</span>
              </div>
              <p className="break-keep text-label text-[color:var(--color-text-tertiary)]">{t('example.body')}</p>
            </div>
          </>
        }
        footer={
          <>
            <KindLegend counts={null} />
            {firstRun ? null : <p className="text-label text-[color:var(--color-text-tertiary)]">{t('stage.tip')}</p>}
          </>
        }
      />
    );
  }

  const key = recentVaultRowKey(record);
  /* Dated only when there is a map: a record without a picture, or with an empty one, has none to date. */
  const counted = !unreached && !organizationFolder && drawnConcepts && !vacant && typeof record.countedAt === 'number' ? computeEditAge(record.countedAt, nowMs) : null;
  const lastMap = counted ? t('stage.lastMap', { when: tSwitch(`age.${counted.key}`, { count: counted.count }) }) : null;
  const state = unreached ? 'unreached' : organizationFolder ? 'organization' : vacant ? 'empty' : picture ? 'map' : 'placeholder';
  const counts = organizationFolder ? countsOfFolder(record) : null;
  const folderIsEmpty = counts?.organization !== undefined && counts.organization.jobs === 0 && counts.organization.documents === 0;
  const footnote = (() => {
    if (state === 'organization') {
      if (counts === null) return folderCountsLabel(null, tSwitch);
      return folderIsEmpty && counts.organization!.sources > 0 ? t('stage.sources', { count: counts.organization!.sources }) : null;
    }
    if (state === 'empty') return t('stage.noConcepts');
    if (state === 'placeholder') return conceptCount !== null ? t('stage.noPictureCounted', { count: conceptCount }) : t('stage.noPicture');
    const isPartial = state === 'map' && drawnConcepts !== null && totalConcepts !== null && drawnConcepts < totalConcepts;
    return isPartial ? t('stage.drawn', { drawn: drawnConcepts, total: totalConcepts }) : null;
  })();
  const tip = organizationFolder ? (folderIsEmpty ? null : t('stage.organizationTip')) : t('stage.tip');
  /* Names that arrive while the folder is shown replace its count by a swap, so they are a picture of their own. */
  const namesAwaited = organizationFolder !== null && organizationFolder.jobNames === null && organizationFolder.jobCount !== 0;
  return (
    <StageFrame
      state={state}
      attributes={{ 'data-stage-folder': key }}
      labelledBy={organizationFolder ? undefined : 'door-stage-title'}
      ariaLabel={organizationFolder ? [record.name, folderCountsLabel(counts, tSwitch), ...spokenWords].join(' · ') : undefined}
      spec={{ key: `folder:${key}${namesAwaited ? ':counted' : ''}`, compose: composeRecord }}
      header={
        /* Keyed by folder, so its words arrive with its picture rather than frames ahead of it. */
        <div key={key} className="door-stage-facts grid min-w-0 gap-0.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="text-[color:var(--color-text-secondary)]">
              <AtlasIcon name={record.folderKind === 'fde' ? 'organization' : record.folderKind === 'code' ? 'code' : 'folder'} size={16} />
            </span>
            <h2 id="door-stage-title" className="truncate text-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{record.name}</h2>
            {record.folderKind ? (
              <span className="shrink-0 rounded-micro border border-[color:var(--color-border-strong)] px-1.5 text-label leading-label text-[color:var(--color-text-tertiary)]">{tSwitch(`kind.${record.folderKind}`)}</span>
            ) : null}
          </div>
          {record.desktopRootPath || lastMap ? (
            <p className="flex min-w-0 whitespace-pre font-mono text-label text-[color:var(--color-text-tertiary)]">
              {record.desktopRootPath ? <FolderPathLine path={record.desktopRootPath} /> : null}
              {lastMap ? <span className="shrink-0">{record.desktopRootPath ? ` · ${lastMap}` : lastMap}</span> : null}
            </p>
          ) : null}
        </div>
      }
      footer={
        <>
          <div key={key} className="door-stage-facts grid gap-1">
            {footnote ? <p data-testid="door-stage-footnote" className="text-label tabular-nums text-[color:var(--color-text-tertiary)]">{footnote}</p> : null}
            {organizationFolder ? null : <KindLegend counts={unreached ? null : (picture?.counts ?? null)} />}
          </div>
          {tip ? <p className="text-label text-[color:var(--color-text-tertiary)]">{tip}</p> : null}
        </>
      }
    />
  );
}
