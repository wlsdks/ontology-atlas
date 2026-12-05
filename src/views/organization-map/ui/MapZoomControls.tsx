import { Minus, Plus, ScanSearch } from 'lucide-react';
import type { RefObject } from 'react';
import { useTranslations } from 'use-intl';

import { ChromeTile, Tooltip } from '@/shared/ui';
import type { OrganizationMapControls } from '@/widgets/organization-map';

/**
 * The map's quiet zoom tiles at the bottom right above the key, beside the panel when one is open: fit everything
 * back in view (the code map's fit tile, `ScanSearch`), then in and out. The same moves as `0`, `+`
 * and `-` on the canvas, for a person who never learns the keys.
 */
export function MapZoomControls({ controls, rightPx }: { controls: RefObject<OrganizationMapControls | null>; rightPx: number }) {
  const t = useTranslations('organization');
  const tiles = [
    { key: 'fit', icon: <ScanSearch />, label: t('map.fit'), run: () => controls.current?.fit() },
    { key: 'in', icon: <Plus />, label: t('map.zoomIn'), run: () => controls.current?.zoomIn() },
    { key: 'out', icon: <Minus />, label: t('map.zoomOut'), run: () => controls.current?.zoomOut() },
  ];
  return (
    <div
      role="group"
      aria-label={t('map.zoom')}
      data-testid="organization-map-zoom"
      className="absolute bottom-12 z-10 flex flex-col gap-2"
      style={{ right: rightPx }}
    >
      {tiles.map((tile) => (
        <div key={tile.key} className="flex">
          <Tooltip content={tile.label} side="left">
            <ChromeTile icon={tile.icon} title="" aria-label={tile.label} onClick={tile.run} data-testid={`organization-map-zoom-${tile.key}`} />
          </Tooltip>
        </div>
      ))}
    </div>
  );
}
