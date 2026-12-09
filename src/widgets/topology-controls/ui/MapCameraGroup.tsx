import { useTranslations } from 'use-intl';
import { CircleHelp, Scan } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { ChromeDivider, ChromeGroup, ChromeSegment } from '@/shared/ui/controls/chrome-group';

interface MapCameraGroupProps {
  onFitView: () => void;
  onOpenShortcuts: () => void;
  /** Below `md` the shortcuts segment shows only outside the path and health panels. */
  shortcutsOnPhone?: boolean;
  className?: string;
  inert?: boolean;
}

/**
 * The map's camera controls in the bottom-right corner, by convention: Fit, then the shortcut
 * sheet, each named and teaching the key it already answers to (0 and ?).
 */
export function MapCameraGroup({ onFitView, onOpenShortcuts, shortcutsOnPhone = false, className, inert }: MapCameraGroupProps) {
  const t = useTranslations('topologyWidgets.controls');
  const tTopology = useTranslations('topology.controls');

  return (
    <ChromeGroup
      inert={inert}
      aria-label={t('cameraGroupAriaLabel')}
      data-testid="map-camera-group"
      data-chrome-group="camera-help"
      className={cn('topology-ui-scale pointer-events-auto', className)}
    >
      <ChromeSegment
        icon={<Scan aria-hidden />}
        kbd="0"
        onClick={onFitView}
        title={t('fitViewTooltip')}
        data-testid="topology-fit-control"
      >
        {t('fitLabel')}
      </ChromeSegment>
      <ChromeDivider className={cn(!shortcutsOnPhone && 'max-md:hidden')} />
      <ChromeSegment
        icon={<CircleHelp aria-hidden />}
        kbd="?"
        onClick={onOpenShortcuts}
        title={tTopology('shortcutsTooltip')}
        data-testid="topology-shortcuts-help-button"
        className={cn(!shortcutsOnPhone && 'max-md:hidden')}
      >
        {t('shortcutsLabel')}
      </ChromeSegment>
    </ChromeGroup>
  );
}
