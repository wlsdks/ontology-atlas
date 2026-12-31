import type { ComponentPropsWithRef, ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';

import { CloseButton } from '../controls/close-button';

/** The material every panel over the map wears, so a lens reads as part of the map. */
export const MAP_PANEL_FRAME =
  'rounded-[var(--map-panel-radius)] border border-[color:var(--map-panel-border)] bg-[color:var(--map-panel-surface)] shadow-[var(--map-panel-shadow)]';

/** A pressable line of a map list: 6px of ground past the text on both sides, focus drawn inside it. */
export const MAP_PANEL_ROW =
  '-mx-1.5 flex w-[calc(100%+0.75rem)] items-center gap-2 rounded-chip px-1.5 text-left transition-colors duration-[var(--motion-fast)] ease-[var(--motion-ease)] hover:bg-[color:var(--map-panel-row-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]';

export const MAP_PANEL_ROW_CHOSEN = 'bg-[color:var(--map-panel-row-active)] hover:bg-[color:var(--map-panel-row-active)]';

/** A `Disclosure` summary in a panel: its plus or minus stands bare, as small as the words. */
export const MAP_PANEL_MORE = "text-label [&>span:first-child]:size-3 [&>span:first-child]:bg-transparent [&>span:first-child>svg]:size-3";

interface MapListPanelProps extends Omit<ComponentPropsWithRef<'section'>, 'title'> {
  /** Names the panel; the heading carries it as its id. */
  titleId: string;
  title: ReactNode;
  /** For a title that is a sentence: it takes a second line where one is too short. */
  wrapTitle?: boolean;
  /** The quiet line under the title. */
  line?: ReactNode;
  /** What the header holds after its line. */
  headerEnd?: ReactNode;
  closeLabel: string;
  onClose: () => void;
  footer?: ReactNode;
}

/**
 * The one shape of a list over the map, in the concept index's seat: a title with its close press, a
 * body that scrolls and a footer that stays, ending above the legend. The map's camera keeps clear of it.
 */
export function MapListPanel({ titleId, title, wrapTitle = false, line, headerEnd, closeLabel, onClose, footer, children, className, ...rest }: MapListPanelProps) {
  return (
    <section
      aria-labelledby={titleId}
      data-topology-camera-obstacle="side-panel"
      className={cn(MAP_PANEL_FRAME, 'pointer-events-auto flex max-h-[calc(var(--map-inspector-max-height)-var(--topology-index-legend-reserve))] w-[var(--topology-index-width)] flex-col', className)}
      {...rest}
    >
      <header className="shrink-0 px-[var(--map-panel-pad)] py-3">
        <div className="flex items-start gap-2">
          <h2 id={titleId} className={cn('min-w-0 flex-1 text-title font-[var(--font-weight-strong)] text-[color:var(--map-panel-text-primary)]', wrapTitle ? 'text-balance break-words' : 'truncate')}>
            {title}
          </h2>
          <CloseButton label={closeLabel} onClick={onClose} className="-my-0.5 -mr-1.5" />
        </div>
        {line ? <p className="mt-0.5 text-label leading-label text-[color:var(--map-panel-text-secondary)]">{line}</p> : null}
        {headerEnd}
      </header>
      {children ? <div className="min-h-0 overflow-y-auto">{children}</div> : null}
      {footer ? <div className="shrink-0 border-t border-[color:var(--map-panel-zone-divider)]">{footer}</div> : null}
    </section>
  );
}

/** A part of a map list between two hairlines. */
export function MapPanelZone({ heading, children, className, ...rest }: ComponentPropsWithRef<'div'> & { heading?: string }) {
  return (
    <div className={cn('flex flex-col gap-2 border-t border-[color:var(--map-panel-zone-divider)] px-[var(--map-panel-pad)] py-3', className)} {...rest}>
      {heading ? <h3 className="text-label text-[color:var(--map-panel-text-tertiary)]">{heading}</h3> : null}
      {children}
    </div>
  );
}
