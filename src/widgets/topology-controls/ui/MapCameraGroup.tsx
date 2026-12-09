import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { CircleHelp, Scan } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { ChromeDivider, ChromeGroup, ChromeSegment } from '@/shared/ui/controls/chrome-group';

interface MapCameraGroupProps {
  /** What the camera frames (the whole map, or a scope of it), as ink before the controls. */
  scope?: ReactNode;
  onFitView: () => void;
  onOpenShortcuts: () => void;
  /** Below `md` the shortcuts segment shows only outside the path and health panels. */
  shortcutsOnPhone?: boolean;
  className?: string;
  inert?: boolean;
}

/**
 * The map's camera controls in the bottom-right corner, by convention: what the camera frames,
 * then Fit, then the shortcut sheet, each named and teaching the key it already answers to (0 and ?).
 */
export function MapCameraGroup({ scope, onFitView, onOpenShortcuts, shortcutsOnPhone = false, className, inert }: MapCameraGroupProps) {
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
      {scope ? (
        // The scope renders nothing when it has no claim to make; its divider goes with it.
        <span data-camera-scope="" className="hidden items-center pl-2 has-[[data-scope-line]]:md:flex">
          {scope}
          <ChromeDivider className="ml-2.5" />
        </span>
      ) : null}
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
