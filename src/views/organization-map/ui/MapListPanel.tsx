import { LocateFixed } from 'lucide-react';
import type { ReactNode } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { controlClass } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import type { OrganizationMapDocument } from '@/widgets/organization-map';

import { unitTree, type UnitRow } from '../model/unit-tree';

/** The panel's width (18rem) and its inset from the stage's edge (1rem): the camera keeps clear of both. */
export const LIST_PANEL_WIDTH_PX = 18 * 16;
export const LIST_PANEL_INSET_PX = 16;

/** The pool hue swatch of a family, the same token the map lights it with. */
const POOL_SWATCH = ['bg-[color:var(--organization-map-pool-1)]', 'bg-[color:var(--organization-map-pool-2)]', 'bg-[color:var(--organization-map-pool-3)]', 'bg-[color:var(--organization-map-pool-4)]'];

/**
 * The Map's floating list at the stage's top left: one sentence says what the Map is for, Find
 * under it, then the units as a short tree, each a unit's name, the swatch of its family's light
 * and how many documents it holds. Pressing a unit moves the camera to it.
 */
export function MapListPanel({
  documents,
  find,
  onShowUnit,
}: {
  documents: readonly OrganizationMapDocument[];
  /** The Find field, with its list. */
  find: ReactNode;
  onShowUnit: (slug: string) => void;
}) {
  const t = useTranslations('organization');
  const locale = useLocale();
  const rows = unitTree(documents, locale);
  return (
    <aside
      aria-label={t('map.stage.listLabel')}
      data-testid="organization-map-list"
      className="pointer-events-auto absolute z-20 flex max-h-[calc(100%-6rem)] flex-col rounded-[var(--map-panel-radius)] border border-[color:var(--map-panel-border)] bg-[color:var(--map-panel-surface)] p-3 shadow-[var(--map-panel-shadow)]"
      style={{ left: LIST_PANEL_INSET_PX, top: LIST_PANEL_INSET_PX, width: LIST_PANEL_WIDTH_PX }}
    >
      <p data-testid="organization-map-purpose" className="mb-3 text-body leading-body text-[color:var(--color-text-secondary)]">
        {t('map.stage.purpose')}
      </p>
      <div className="mb-3 shrink-0">{find}</div>
      {rows.length > 0 ? (
        <nav aria-label={t('map.stage.unitsLabel')} className="-mx-1 min-h-0 overflow-y-auto">
          <h2 className="mb-1 px-1 text-label leading-label text-[color:var(--color-text-tertiary)]">{t('map.stage.unitsLabel')}</h2>
          <ul className="flex flex-col">
            {rows.map((row) => (
              <UnitRowButton key={row.slug} row={row} onShow={onShowUnit} />
            ))}
          </ul>
        </nav>
      ) : null}
    </aside>
  );
}

function UnitRowButton({ row, onShow }: { row: UnitRow; onShow: (slug: string) => void }) {
  const t = useTranslations('organization');
  return (
    <li>
      <button
        type="button"
        data-testid="organization-map-unit-row"
        data-slug={row.slug}
        aria-label={t('map.stage.showUnit', { title: row.title, count: row.count })}
        title={t('map.stage.showUnit', { title: row.title, count: row.count })}
        onClick={() => onShow(row.slug)}
        className={controlClass({ shape: 'row', size: 'sm', tone: 'muted', hoverInk: 'strong', className: 'group w-full min-h-8 gap-2 text-left' })}
        style={{ paddingLeft: 8 + row.depth * 14 }}
      >
        <span aria-hidden className={`size-2 flex-none rounded-full ${row.depth === 0 ? POOL_SWATCH[row.hue % POOL_SWATCH.length] : 'bg-[color:var(--color-text-quaternary)]'}`} />
        <span className={`min-w-0 flex-1 truncate ${row.depth === 0 ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]'}`}>{row.title}</span>
        <span className="flex-none tabular-nums text-label leading-label text-[color:var(--color-text-tertiary)]">{row.count}</span>
        <LocateFixed aria-hidden size={ICON_SIZE.sm} className="flex-none text-[color:var(--color-text-quaternary)] transition-colors group-hover:text-[color:var(--color-text-primary)]" />
      </button>
    </li>
  );
}
