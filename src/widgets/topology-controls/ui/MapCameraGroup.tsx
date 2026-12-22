import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { CircleHelp, Scan } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { ChromeDivider, ChromeGroup, ChromeSegment } from '@/shared/ui/controls/chrome-group';

interface MapCameraGroupProps {
  /** What the camera frames (the whole map, or a scope of it), as ink before the controls. */
  scope?: ReactNode;
  /** Absent while the map holds no concept: there is nothing to fit. */
  onFitView?: () => void;
  onOpenShortcuts: () => void;
  className?: string;
  inert?: boolean;
}

/**
 * The map's camera controls in the bottom-right corner, by convention: what the camera frames,
 * then Fit, then the shortcut sheet, each named and teaching the key it already answers to (0 and ?).
 */
export function MapCameraGroup({ scope, onFitView, onOpenShortcuts, className, inert }: MapCameraGroupProps) {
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
        <span data-camera-scope="" className="hidden items-center pl-2 has-[[data-scope-line]]:flex group-data-[scope-fits=false]/bottom-row:invisible group-data-[scope-fits=false]/bottom-row:absolute">
          {scope}
          <ChromeDivider className="ml-2.5" />
        </span>
      ) : null}
      {onFitView ? (
        <>
          <ChromeSegment
            icon={<Scan aria-hidden />}
            kbd="0"
            onClick={onFitView}
            title={t('fitViewTooltip')}
            data-testid="topology-fit-control"
          >
            {t('fitLabel')}
          </ChromeSegment>
          <ChromeDivider />
        </>
      ) : null}
      <ChromeSegment
        icon={<CircleHelp aria-hidden />}
        kbd="?"
        onClick={onOpenShortcuts}
        title={tTopology('shortcutsTooltip')}
        data-testid="topology-shortcuts-help-button"
      >
        {t('shortcutsLabel')}
      </ChromeSegment>
    </ChromeGroup>
  );
}
