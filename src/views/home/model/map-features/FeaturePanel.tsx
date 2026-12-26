import { lazy, useLayoutEffect, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';

import type { MapPanelProps, MapPart } from '@/shared/lib/features/map-seat';
import { useEscapeLayer } from '@/shared/lib/overlays/escape-layers';
import { Button, CloseButton, Surface } from '@/shared/ui';
import { FeaturePart } from '@/shared/ui/features/feature-part';

type Load = MapPart<string>['panel'];
/** `lazy` keeps a load that failed for good, so another try needs another one. */
const loading = (load: Load) => lazy(() => load().then((panel) => ({ default: panel })));

/** One listed feature's panel. What it throws, or a file that does not load, is said where it would stand. */
export function FeaturePanel({ id, load, ...seat }: MapPanelProps & { id: string; load: Load }) {
  const { opening, map } = seat;
  const [drawn, setDrawn] = useState(() => ({ opening: opening.key, Panel: loading(load), hasFailed: false }));
  if (drawn.opening !== opening.key) setDrawn({ opening: opening.key, Panel: drawn.hasFailed ? loading(load) : drawn.Panel, hasFailed: false });
  const { Panel } = drawn;
  return (
    <FeaturePart
      id={id}
      resetKey={opening.key}
      onFailed={() => {
        setDrawn((now) => ({ ...now, hasFailed: true }));
        map.standsOnReturn(false);
      }}
      failed={(retry) => (
        <PanelFailed
          {...seat}
          onRetry={() => {
            setDrawn({ opening: opening.key, Panel: loading(load), hasFailed: false });
            map.standsOnReturn(true);
            retry();
          }}
        />
      )}
    >
      <Panel {...seat} />
    </FeaturePart>
  );
}

function PanelFailed({ open, map, onExited, onRetry }: MapPanelProps & { onRetry: () => void }) {
  const t = useTranslations('topology.widgetError');
  const again = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => { if (open) again.current?.focus({ preventScroll: true }); }, [open]);
  useEscapeLayer({ open, onEscape: map.close });
  return (
    <Surface
      open={open} onExited={onExited} as="aside" role="alert" origin="top right" data-testid="map-feature-panel-failed"
      data-fixed-surface-role="selected-node-inspector" data-topology-camera-obstacle="side-panel"
      className="topology-ui-scale pointer-events-auto fixed inset-x-auto right-[var(--topology-node-popover-right-inset)] top-[var(--topology-node-popover-top)] z-40 w-[var(--map-panel-width)] space-y-2 rounded-panel border border-[color:var(--map-panel-border)] bg-[color:var(--map-panel-surface)] p-4 shadow-[var(--shadow-elevation-dock-side)]"
    >
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 text-body leading-body font-[var(--font-weight-strong)] text-[color:var(--map-panel-text-primary)]">{t('panelTitle')}</p>
        <CloseButton className="-my-1.5 -mr-1.5" label={t('close')} onClick={map.close} />
      </div>
      <p className="break-keep text-label leading-label text-[color:var(--map-panel-text-secondary)]">{t('body')}</p>
      <Button ref={again} variant="outline" size="sm" onClick={onRetry}>{t('retry')}</Button>
    </Surface>
  );
}
