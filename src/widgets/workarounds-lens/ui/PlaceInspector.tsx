import type { ReactNode } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import type { WorkaroundFinding, WorkaroundPlace } from '@/shared/lib/workarounds';
import { CloseButton } from '@/shared/ui';

import { changeOver, splitFolder, unmergedFixed, type FixState } from '../model/lens-model';
import { FilePath, FindingLine, FixArea, actionClass, useShapeLabel, type FixAreaActions, type LensAgent } from './FixArea';
import { LENS_PANEL_FRAME } from './lens-frame';

/** How many of a place's shapes and files the inspector lists. */
const SHAPES_SHOWN = 3;
const FILES_SHOWN = 5;

const sameLine = (a: WorkaroundFinding, b: WorkaroundFinding) => a.file === b.file && a.line === b.line;

/**
 * The selected place at the map's right inset: its count against eight weeks ago, the most copied
 * shapes with one real line each, its files, what counts as fixed, and the one press to fix it.
 * Once a fix exists its run or result comes first, under the header, and the lines it removed
 * are struck where the shapes show them.
 */
export function PlaceInspector({
  place,
  since,
  name,
  fixState,
  agentReady,
  agent,
  actions,
  onPutOnMap,
  onClose,
}: {
  place: WorkaroundPlace;
  /** The day the eight-week baseline was counted, formatted; null when the history is shorter. */
  since: string | null;
  name: string;
  fixState: FixState;
  agentReady: boolean;
  agent: LensAgent;
  actions: FixAreaActions;
  onPutOnMap: (folder: string) => void;
  onClose: () => void;
}) {
  const t = useTranslations('topology.workarounds');
  const tTopology = useTranslations('topology');
  const format = useFormatter();
  const shapeLabel = useShapeLabel();
  const change = changeOver(place.count, place.countEightWeeksAgo);
  const offMap = place.conceptId === null;
  const folder = splitFolder(place.folder);
  const title = offMap ? folder.name : name;
  const target = place.shapes[0] ?? null;
  const fixed = unmergedFixed(fixState);
  const fixArea = <FixArea placeId={place.id} target={target} state={fixState} agentReady={agentReady} agent={agent} actions={actions} />;
  const fixExists = fixState.kind !== 'none';

  return (
    <section
      aria-label={offMap ? t('offMapRow', { folder: place.folder }) : title}
      data-testid="workarounds-inspector"
      data-place={place.id}
      className={`${LENS_PANEL_FRAME} pointer-events-auto flex min-h-0 max-h-[var(--map-inspector-max-height)] w-[var(--map-panel-width)] flex-col`}
    >
      {/* Branch, folder and file names have no spaces: every line here may break inside a word that is wider than it. */}
      <div className="min-h-0 overflow-y-auto [overflow-wrap:anywhere]">
        <header className="flex items-start gap-2 px-[var(--map-panel-pad)] py-3">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <h2 className="truncate text-title font-[var(--font-weight-strong)] text-[color:var(--map-panel-text-primary)]" title={offMap ? place.folder : title}>
              {title}
            </h2>
            {offMap ? <p className="truncate text-label text-[color:var(--map-panel-text-tertiary)]">{t('offMapWhere', { parent: folder.parent })}</p> : null}
            <p className="flex items-baseline gap-2">
              <span data-testid="workarounds-inspector-count" className="font-mono text-display tabular-nums text-[color:var(--map-panel-text-primary)]">
                {format.number(place.count)}
              </span>
              {change && since ? <span data-testid="workarounds-inspector-change" className="text-label text-[color:var(--map-panel-text-tertiary)]">{t('chipSince', { ...change, since })}</span> : null}
            </p>
          </div>
          <CloseButton label={tTopology('controls.close')} onClick={onClose} />
        </header>

        {fixExists ? <Zone testId="workarounds-fix-zone">{fixArea}</Zone> : null}

        {offMap ? (
          <Zone>
            <p className="text-label leading-label text-[color:var(--map-panel-text-secondary)]">{t('offMapHint')}</p>
            <div className="flex">
              <button type="button" data-testid="workarounds-put-on-map" className={actionClass(false)} onClick={() => onPutOnMap(place.folder)}>
                {t('putOnMap')}
              </button>
            </div>
            {agent ? (
              <p className="text-label leading-label text-[color:var(--map-panel-text-tertiary)]">{t('putOnMapScope', { agent: agent.name, folder: place.folder })}</p>
            ) : null}
          </Zone>
        ) : null}

        <Zone heading={t('mostCopied')}>
          <ul className="flex flex-col gap-3">
            {place.shapes.slice(0, SHAPES_SHOWN).map((entry) => {
              const removed = fixed ? fixed.removed.filter((finding) => finding.shape === entry.shape) : [];
              const exampleRemoved = removed.some((finding) => sameLine(finding, entry.example));
              const line = exampleRemoved || removed.length === 0 ? entry.example : removed[0]!;
              return (
                <li key={entry.shape} data-testid="workarounds-shape" data-shape={entry.shape} className="flex flex-col gap-1">
                  <div className="flex flex-wrap items-baseline justify-end gap-x-2">
                    <span className="min-w-0 flex-1 basis-40 truncate text-body text-[color:var(--map-panel-text-primary)]">{shapeLabel(entry.shape, entry.rule)}</span>
                    <span className="shrink-0 font-mono text-label tabular-nums text-[color:var(--map-panel-text-tertiary)]">
                      {t('shapeCount', { count: entry.count })}
                      {removed.length > 0 ? <span className="text-[color:var(--map-panel-text-secondary)]"> · {t('shapeGone', { count: removed.length })}</span> : null}
                    </span>
                  </div>
                  <FindingLine finding={line} base={place.folder} struck={removed.length > 0} />
                </li>
              );
            })}
          </ul>
        </Zone>

        <Zone heading={t('files')}>
          <ul className="flex flex-col gap-1">
            {place.files.slice(0, FILES_SHOWN).map((file) => (
              <li key={file.file} className="flex items-baseline gap-2 text-label">
                <FilePath path={file.file} base={place.folder} className="flex-1 text-[color:var(--map-panel-text-secondary)]" />
                <span className="shrink-0 font-mono tabular-nums text-[color:var(--map-panel-text-tertiary)]">{format.number(file.count)}</span>
              </li>
            ))}
          </ul>
        </Zone>

        {fixExists ? null : (
          <Zone>
            <p className="text-label leading-label text-[color:var(--map-panel-text-tertiary)]">{t('countsWhen')}</p>
            {fixArea}
          </Zone>
        )}
      </div>
    </section>
  );
}

function Zone({ heading, testId, children }: { heading?: string; testId?: string; children: ReactNode }) {
  return (
    <div data-testid={testId} className="flex flex-col gap-2 border-t border-[color:var(--map-panel-zone-divider)] px-[var(--map-panel-pad)] py-3">
      {heading ? <h3 className="text-label text-[color:var(--map-panel-text-tertiary)]">{heading}</h3> : null}
      {children}
    </div>
  );
}
