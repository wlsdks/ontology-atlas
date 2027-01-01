import { hisRoomOnTheTitleBar, moruShownPreference, moruSizePreference } from '@/features/moru';
import { slideOf, slideX, slidBy } from '@/shared/motion/slide';
import type { PanelMove } from '@/widgets/agent-talk-panel';
import { tellMapRoomMoves } from '@/widgets/ontology-map';

/** What stands at the map's right and goes with the panel's edge. */
const TOOL_ROW_END = '[data-toolbar-right-column]';
const KEEPS_TO_THE_EDGE = '[data-testid="map-camera-line"], [data-fixed-surface-role="selected-node-inspector"], [data-talk-ground]';
/** Between the title bar's last tool and the open panel, or the window's edge while Moru's door is that tool. */
export const BAR_END_BESIDE_THE_PANEL = 24;
const LEGEND = '[data-testid="map-legend"]';

/** The map's part of the panel's movement: its camera by the map's own way, its controls by `transform`. */
export function followPanel(page: HTMLElement, { kind, takesFromRight, durationMs, isSeen }: PanelMove): void {
  tellMapRoomMoves({ durationMs });
  if (!isSeen) return;
  const follow = (element: HTMLElement, reach: number) => {
    const zoom = (element as HTMLElement & { currentCSSZoom?: number }).currentCSSZoom ?? 1;
    const now = slideOf(element)?.playState === 'running' ? slidBy(element) : 0;
    slideX(element, { from: now + reach / zoom, to: 0, durationMs });
  };
  // Under the open panel's edge the bar's end no longer keeps Moru's room.
  const given = kind === 'resizes' || !moruShownPreference.read() ? 0 : hisRoomOnTheTitleBar(moruSizePreference.read()) - BAR_END_BESIDE_THE_PANEL;
  for (const end of page.querySelectorAll<HTMLElement>(TOOL_ROW_END)) follow(end, takesFromRight - Math.sign(takesFromRight) * given);
  for (const bar of page.querySelectorAll<HTMLElement>(KEEPS_TO_THE_EDGE)) follow(bar, takesFromRight);
  // On the way out the legend is wide again before the camera's line has left its room.
  if (kind === 'hides') page.querySelector<HTMLElement>(LEGEND)?.animate({ opacity: [0, 0, 1], offset: [0, 0.67, 1] }, { duration: durationMs });
}
