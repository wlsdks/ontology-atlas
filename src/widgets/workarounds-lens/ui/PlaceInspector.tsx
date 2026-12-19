import type { ReactNode } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import type { PlaceId, WorkaroundPlace, WorkaroundShape } from '@/shared/lib/workarounds';
import { CloseButton } from '@/shared/ui';

import { changeOver, type FixState } from '../model/lens-model';
import { FilePath, FindingLine, FixArea, actionClass, useShapeLabel, type FixAreaActions } from './FixArea';
import { LENS_PANEL_FRAME } from './lens-frame';

/** How many of a place's shapes and files the inspector lists. */
const SHAPES_SHOWN = 3;
const FILES_SHOWN = 5;

/**
 * The selected place at the map's right inset: its count against eight weeks ago, the most copied
 * shapes with one real line each, its files, what counts as fixed, and the one press to fix it.
 */
export function PlaceInspector({
  place,
  name,
  fixState,
  agentReady,
  agent,
  branchPreview,
  actions,
  onPutOnMap,
  onClose,
}: {
  place: WorkaroundPlace;
  name: string;
  fixState: FixState;
  agentReady: boolean;
  agent: { name: string; provider: string } | null;
  branchPreview: (placeId: PlaceId, shape: WorkaroundShape) => string | null;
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
  const target = place.shapes[0]?.shape ?? null;
  const title = offMap ? t('offMapRow', { folder: place.folder }) : name;

  return (
    <section
      aria-label={title}
      data-testid="workarounds-inspector"
      data-place={place.id}
      className={`${LENS_PANEL_FRAME} pointer-events-auto flex max-h-[var(--map-inspector-max-height)] w-[var(--map-panel-width)] flex-col`}
    >
      <div className="min-h-0 overflow-y-auto">
        <header className="flex items-start gap-2 px-[var(--map-panel-pad)] py-3">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <h2 className="line-clamp-2 [overflow-wrap:anywhere] text-title font-[var(--font-weight-strong)] text-[color:var(--map-panel-text-primary)]" title={title}>
              {title}
            </h2>
            <p className="flex items-baseline gap-2">
              <span data-testid="workarounds-inspector-count" className="font-mono text-display tabular-nums text-[color:var(--map-panel-text-primary)]">
                {format.number(place.count)}
              </span>
              {change ? (
                <span className="text-label text-[color:var(--map-panel-text-tertiary)]">{t('chipChange', change)}</span>
              ) : null}
            </p>
          </div>
          <CloseButton label={tTopology('controls.close')} onClick={onClose} />
        </header>

        {offMap ? (
          <Zone>
            <p className="text-label leading-label text-[color:var(--map-panel-text-secondary)]">{t('offMapHint')}</p>
            <div className="flex">
              <button type="button" data-testid="workarounds-put-on-map" className={actionClass(false)} onClick={() => onPutOnMap(place.folder)}>
                {t('putOnMap')}
              </button>
            </div>
            {agent ? (
              <p className="text-label leading-label text-[color:var(--map-panel-text-tertiary)]">
                {t('putOnMapScope', { agent: agent.name, folder: place.folder })}
              </p>
            ) : null}
          </Zone>
        ) : null}

        <Zone heading={t('mostCopied')}>
          <ul className="flex flex-col gap-3">
            {place.shapes.slice(0, SHAPES_SHOWN).map((entry) => (
              <li key={entry.shape} data-testid="workarounds-shape" data-shape={entry.shape} className="flex flex-col gap-1">
                <div className="flex items-baseline gap-2">
                  <span className="min-w-0 flex-1 truncate text-body text-[color:var(--map-panel-text-primary)]">
                    {shapeLabel(entry.shape, entry.example.rule)}
                  </span>
                  <span className="shrink-0 font-mono text-label tabular-nums text-[color:var(--map-panel-text-tertiary)]">
                    {t('shapeCount', { count: entry.count })}
                  </span>
                </div>
                <FindingLine finding={entry.example} base={place.folder} />
              </li>
            ))}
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

        <Zone>
          <p className="text-label leading-label text-[color:var(--map-panel-text-tertiary)]">{t('countsWhen')}</p>
          <FixArea
            placeId={place.id}
            shape={target}
            state={fixState}
            agentReady={agentReady}
            agent={agent}
            branchPreview={target ? branchPreview(place.id, target) : null}
            actions={actions}
          />
        </Zone>
      </div>
    </section>
  );
}

function Zone({ heading, children }: { heading?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 border-t border-[color:var(--map-panel-zone-divider)] px-[var(--map-panel-pad)] py-3 first:border-t-0">
      {heading ? <h3 className="text-label text-[color:var(--map-panel-text-tertiary)]">{heading}</h3> : null}
      {children}
    </div>
  );
}
