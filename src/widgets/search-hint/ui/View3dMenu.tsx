import { useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import { Bookmark, BookmarkPlus, Check, FileText, Hexagon, History, LayoutGrid, Map as MapIcon, RefreshCcw, Spline, Sun, TriangleAlert, Waypoints } from 'lucide-react';
import { useEscapeLayer } from '@/shared/lib/overlays/escape-layers';
import { armMapLayoutMorph } from '@/shared/lib/map-canvas/map-layout-morph-store';
import { usePanelPresence } from '@/shared/lib/render-timing/use-presence';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { useRovingRadioGroup } from '@/shared/lib/keyboard/use-roving-radio-group';
import { menuRow, menuRowNote, menuRule, menuSurface } from '@/shared/ui/surfaces/menu-surface';
import { transientSurface } from '@/shared/ui/surfaces/transient-surface';
import { useMapView, writeMapView } from '@/shared/lib/preferences/map-view-preferences';
import type { MapLayoutView } from '@/shared/lib/map-canvas/map-layout-morph-store';

/**
 * The View menu the command bar's View segment opens: only what is about the view. The map shapes
 * are one radio list, each naming under it the question it answers; then what the map brightens or
 * gathers, its arrangement, and the door to the same concepts as documents. A lens whose own chip the
 * toolbar has folded away gets its row here, so neither is ever out of reach.
 */

/** Every view the menu offers, in list order. */
const VIEW_ORDER: readonly MapLayoutView[] = ['flat', 'hex', 'neural'];

const CHOICE_ICON: Record<MapLayoutView, typeof MapIcon> = {
  flat: MapIcon,
  hex: Hexagon,
  neural: Waypoints,
};

/** Neural keeps the message key its row had as the `coupling` arrangement. */
export function viewMessageKey(view: MapLayoutView): string {
  return view === 'neural' ? 'coupling' : view;
}

/** A saved concept set as the menu lists it: the two most recent, each with its member count. */
export interface ViewMenuConceptSet {
  id: string;
  name: string;
  count: number;
  /** The count in words, for whoever does not see where it stands. */
  countLabel: string;
  onSelect: () => void;
}

/** What the menu offers beyond the map shape; each row runs its action and closes the menu. */
export interface ViewMenuActions {
  conceptSets?: readonly ViewMenuConceptSet[];
  /** Opens the saved concept sets list at this menu's anchor, replacing the menu. */
  onManageConceptSets?: () => void;
  onRelayout: () => void;
  arranging?: boolean;
  onOpenDocuments?: () => void;
  /** Opens the selected project arranged by domain. */
  onOpenDomains?: () => void;
  /** The Recent changes lens, which keeps recently changed concepts bright; it lives only here. */
  recentChanges?: ViewMenuToggle & {
    days: number;
    /** Why the row cannot be pressed: nothing changed in those days. */
    blockedReason?: string;
  };
  /** The concepts visited this session, opened as the Visited chip opens them; none before the second visit. */
  history?: { label: string; count: number; onOpen: () => void };
  /** The lens of scopes tickets often went beyond, in the app with a folder open; it switches the map to Flat. It has no chip, so its row always stands. */
  outside?: ViewMenuToggle;
  /** The workarounds lens, in the app with a folder open; it switches the map to Flat. */
  workarounds?: ViewMenuToggle;
}

interface ViewMenuToggle {
  pressed: boolean;
  onToggle: () => void;
}

/**
 * The canvas is the one surface a dismissing press must not also act on. Matched by
 * element type, since `search-hint` may not import its sibling `ontology-map`.
 */
function isMapCanvas(target: Node): boolean {
  const element = target instanceof Element ? target : target.parentElement;
  return element?.closest('canvas') != null;
}

/** A row that stands in for a toolbar chip shows only while the toolbar has folded that chip away. */
const WHILE_HISTORY_FOLDED = 'hidden group-data-[toolbar-folded~=history-chip]/map-toolbar:flex';
const WHILE_WORKAROUNDS_FOLDED = 'hidden group-data-[toolbar-folded~=workaround-chip]/map-toolbar:flex';

const CHOSEN = <Check aria-hidden className="size-4 text-[color:var(--map-panel-text-primary)]" />;

function MenuRow({
  icon,
  label,
  hint,
  trailing,
  active = false,
  className,
  ...rest
}: {
  icon: ReactNode;
  label: ReactNode;
  hint?: ReactNode;
  trailing?: ReactNode;
  active?: boolean;
  className?: string;
} & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'className'>) {
  return (
    <button
      type="button"
      className={menuRow('map', { active, className })}
      {...rest}
    >
      {icon}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-body leading-body">{label}</span>
        {hint ? (
          // Balanced so a two-line hint never leaves one word alone on its second line.
          <span className={cn('break-keep text-balance', menuRowNote('map'))}>{hint}</span>
        ) : null}
      </span>
      {trailing ? (
        <span className={cn('ml-auto inline-flex shrink-0 items-center tabular-nums', menuRowNote('map'))}>
          {trailing}
        </span>
      ) : null}
    </button>
  );
}

export function View3dMenu({
  open,
  onClose,
  anchorRef,
  groupId,
  actions,
}: {
  open: boolean;
  /** `returnFocus`: a choice or Escape gives focus back to the View segment; an outside press does not. */
  onClose: (returnFocus: boolean) => void;
  groupId?: string;
  anchorRef?: RefObject<HTMLElement | null>;
  actions?: ViewMenuActions;
}) {
  const t = useTranslations('searchWidgets.hint');
  const tControls = useTranslations('topology.controls');
  const tRail = useTranslations('navRail');
  const tWorkarounds = useTranslations('topology.workarounds');
  const tOutside = useTranslations('topology.outside');
  const value = useMapView();
  const boxRef = useRef<HTMLDivElement | null>(null);
  const presence = usePanelPresence(open);
  const reducedMotion = usePrefersReducedMotion();

  const write = (next: MapLayoutView) => {
    if (next !== value) armMapLayoutMorph();
    writeMapView(next);
  };

  /*
   * Arrow keys change the view with the menu still open, so the map follows while
   * watching; a press, Enter included, chooses, closes and returns focus to the segment.
   */
  const group = useRovingRadioGroup({ value, values: VIEW_ORDER, onChange: write });

  // On open, focus the checked view. The box mounts one commit after `open`, so both are
  // awaited. A layout effect, or an Escape landing before a passive effect lets that
  // effect focus the closing radio and drop focus to <body>.
  const boxMounted = presence.mounted;
  useLayoutEffect(() => {
    if (!open || !boxMounted) return;
    boxRef.current?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')?.focus({ preventScroll: true });
  }, [open, boxMounted]);

  /*
   * Closes on an outside press or Esc, with no scrim or trap: the map stays visible while
   * choosing.
   */
  useEscapeLayer({ open, onEscape: () => onClose(true) });
  useEffect(() => {
    if (!open) return;
    /*
     * Putting the menu away must not walk the map. The anchor is not outside, or the segment
     * closes and reopens it in one batch. A dismissing press on the canvas is swallowed on
     * pointerdown and the following click, or it selects a node and writes trail and the
     * URL's `open=` state; other chrome still acts on the first press.
     */
    const onDown = (e: PointerEvent) => {
      const box = boxRef.current;
      if (!(e.target instanceof Node)) return;
      if (box?.contains(e.target)) return;
      if (anchorRef?.current?.contains(e.target)) return;
      onClose(false);
      if (!isMapCanvas(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      const swallowClick = (click: Event) => {
        click.preventDefault();
        click.stopPropagation();
      };
      document.addEventListener('click', swallowClick, { capture: true, once: true });
      // If no click follows (a drag, a press that left the canvas), the person's next press or key
      // drops the trap, so it never eats a click of a later gesture.
      const dropTrap = () => {
        document.removeEventListener('click', swallowClick, true);
        document.removeEventListener('pointerdown', dropTrap, true);
        document.removeEventListener('keydown', dropTrap, true);
      };
      document.addEventListener('pointerdown', dropTrap, true);
      document.addEventListener('keydown', dropTrap, true);
    };
    // Capture phase, or the map canvas swallows pointerdown first and the menu stays open.
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [anchorRef, onClose, open]);

  if (!presence.mounted) return null;

  const runAndClose = (action: (() => void) | undefined) => () => {
    onClose(true);
    action?.();
  };

  return (
    <div
      ref={boxRef}
      {...transientSurface('menu')}
      data-testid="topology-view-3d-menu"
      data-map-layout-pick=""
      data-state={presence.exiting ? 'closed' : 'open'}
      className={cn(
        reducedMotion ? 'overlay-fade-only' : 'overlay-spring-surface',
        presence.exiting && 'pointer-events-none',
        // Row text lines up with the segment's icon; the top clears the bar by 8px. Growing
        // leftward would put it under INDEX.
        'absolute -left-1.5 top-[calc(100%+var(--chrome-group-inset)+1px+8px)] z-40 w-72 max-w-[calc(100vw-2rem)] whitespace-normal',
        menuSurface('map'),
        // It ends inside the smallest window, and its last rows scroll into reach.
        'max-h-[calc(100dvh-var(--chrome-inset)*2-var(--chrome-tile-size)-8px-var(--app-status-bar-height,0px))] overflow-y-auto overscroll-contain',
      )}
    >
      <div {...group.groupProps} id={groupId} aria-label={t('mapViewAriaLabel')}>
        {VIEW_ORDER.map((choice, index) => {
          const active = choice === value;
          const item = group.itemProps(index);
          const Icon = CHOICE_ICON[choice];
          return (
            <MenuRow
              key={choice}
              {...item}
              onClick={() => {
                item.onClick();
                onClose(true);
              }}
              data-testid={`topology-view-3d-choice-${choice}`}
              active={active}
              icon={<Icon aria-hidden />}
              label={t(`view3dChoice.${viewMessageKey(choice)}`)}
              hint={t(`view3dHint.${viewMessageKey(choice)}`)}
              trailing={active ? CHOSEN : null}
            />
          );
        })}
      </div>
      {actions ? (
        <>
          <div aria-hidden className={menuRule('map')} />
          {actions.recentChanges ? (
            <MenuRow
              data-testid="topology-view-menu-recent"
              aria-pressed={actions.recentChanges.pressed}
              disabled={actions.recentChanges.blockedReason !== undefined}
              title={actions.recentChanges.blockedReason}
              active={actions.recentChanges.pressed}
              icon={<Sun aria-hidden />}
              label={t('viewMenuRecent', { days: actions.recentChanges.days })}
              trailing={actions.recentChanges.pressed ? CHOSEN : null}
              onClick={runAndClose(actions.recentChanges.onToggle)}
            />
          ) : null}
          {actions.outside ? (
            <MenuRow
              data-testid="topology-view-menu-outside"
              aria-pressed={actions.outside.pressed}
              active={actions.outside.pressed}
              icon={<Spline aria-hidden />}
              label={tOutside('title')}
              trailing={actions.outside.pressed ? CHOSEN : null}
              onClick={runAndClose(actions.outside.onToggle)}
            />
          ) : null}
          {actions.workarounds ? (
            <MenuRow
              data-testid="topology-view-menu-workarounds"
              className={WHILE_WORKAROUNDS_FOLDED}
              aria-pressed={actions.workarounds.pressed}
              active={actions.workarounds.pressed}
              icon={<TriangleAlert aria-hidden />}
              label={tWorkarounds('viewMenuRow')}
              trailing={actions.workarounds.pressed ? CHOSEN : null}
              onClick={runAndClose(actions.workarounds.onToggle)}
            />
          ) : null}
          {actions.history ? (
            <MenuRow
              data-testid="topology-view-menu-history"
              className={WHILE_HISTORY_FOLDED}
              icon={<History aria-hidden />}
              label={actions.history.label}
              trailing={actions.history.count}
              onClick={runAndClose(actions.history.onOpen)}
            />
          ) : null}
          {actions.onManageConceptSets ? (
            <>
              {actions.conceptSets?.map((set) => (
                <MenuRow
                  key={set.id}
                  data-testid="topology-view-menu-concept-set"
                  aria-label={`${set.name}, ${set.countLabel}`}
                  title={set.name}
                  icon={<Bookmark aria-hidden />}
                  label={set.name}
                  trailing={set.count}
                  onClick={runAndClose(set.onSelect)}
                />
              ))}
              <MenuRow
                data-testid="saved-constellations-open"
                icon={<BookmarkPlus aria-hidden />}
                label={t('manageSetsLabel')}
                onClick={runAndClose(actions.onManageConceptSets)}
              />
            </>
          ) : null}
          <MenuRow
            data-testid="topology-auto-arrange"
            data-arranging={actions.arranging ? 'true' : 'false'}
            icon={<RefreshCcw aria-hidden className={cn(actions.arranging && 'motion-safe:animate-spin')} />}
            label={t('relayoutLabel')}
            onClick={runAndClose(actions.onRelayout)}
          />
          {actions.onOpenDocuments ? (
            <MenuRow
              data-testid="map-open-documents"
              icon={<FileText aria-hidden />}
              label={tControls('documentsLabel')}
              onClick={runAndClose(actions.onOpenDocuments)}
            />
          ) : null}
          {actions.onOpenDomains ? (
            <MenuRow
              data-testid="map-open-domains"
              icon={<LayoutGrid aria-hidden />}
              label={tRail('projects')}
              onClick={runAndClose(actions.onOpenDomains)}
            />
          ) : null}
        </>
      ) : null}
    </div>
  );
}
