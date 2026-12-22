import { useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import { Bookmark, BookmarkPlus, Check, Code, FileText, Hexagon, History, Map as MapIcon, Play, RefreshCcw, Square, Sun, TriangleAlert, Type, Waypoints } from 'lucide-react';
import { useEscapeLayer } from '@/shared/lib/overlays/escape-layers';
import { armMapLayoutMorph } from '@/shared/lib/map-canvas/map-layout-morph-store';
import { usePanelPresence } from '@/shared/lib/render-timing/use-presence';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { useRovingRadioGroup } from '@/shared/lib/keyboard/use-roving-radio-group';
import { controlClass } from '@/shared/ui/control-class';
import { transientSurface } from '@/shared/ui/surfaces/transient-surface';
import { useMapView, writeMapView } from '@/shared/lib/preferences/map-view-preferences';
import { useAudiencePlain } from '@/shared/lib/preferences/audience-preference';
import type { MapLayoutView } from '@/shared/lib/map-canvas/map-layout-morph-store';

/**
 * The View menu the command bar's View segment opens: how the map is drawn, in one place.
 * Map shape first (every offered view, flat included, is one radio list so the current view reads
 * from one place; rows name the visible shape, never the internal key), then the words (the open
 * folder's view mode), then the saved concept sets, the Recent lens, the rare layout actions, and
 * the documents door. Each row is its icon and its word; a map shape names under it the question it
 * answers, and Replay, whose effect a word cannot show, keeps a line under it too.
 */

/** Developer, then General (plain words); the values `useAudiencePlain` keeps for the open folder. */
const WORDS_CHOICES: readonly boolean[] = [false, true];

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
  /** Starts the growth replay, or stops a running one. */
  onReplayGrowth?: () => void;
  growthReplaying?: boolean;
  onOpenDocuments?: () => void;
  /** The Recent changes lens, which keeps recently changed concepts bright; it lives only here. */
  recentChanges?: ViewMenuToggle;
  /** The concepts visited this session, opened as the History chip opens them; none before the first visit. */
  history?: { label: string; count: number; onOpen: () => void };
  /** The workarounds lens, in the app with a folder open; it switches the map to Flat. */
  workarounds?: Omit<ViewMenuToggle, 'hint' | 'disabled'>;
}

interface ViewMenuToggle {
  hint?: string;
  pressed: boolean;
  disabled: boolean;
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

const ROW_CLASS = 'w-full items-center gap-2.5 px-2.5 py-1.5 text-left [&>svg]:size-3.5 [&>svg]:shrink-0';
const ACTIVE_ROW_CLASS =
  'bg-[color:var(--chrome-active-surface)] text-[color:var(--color-text-primary)] shadow-[inset_0_0_0_1px_var(--chrome-active-border)] hover:bg-[color:var(--chrome-active-surface)]';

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
      className={controlClass({
        shape: 'row',
        size: 'md',
        hoverSurface: 'lift',
        className: cn(
          ROW_CLASS,
          'min-h-8 text-[color:var(--color-text-secondary)] hover:bg-[color:var(--color-overlay-2)] hover:text-[color:var(--color-text-primary)]',
          active && ACTIVE_ROW_CLASS,
          className,
        ),
      })}
      {...rest}
    >
      {icon}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-body leading-body">{label}</span>
        {hint ? (
          // Balanced so a two-line hint never leaves one word alone on its second line.
          <span className="break-keep text-balance text-label leading-label text-[color:var(--color-text-quaternary)]">{hint}</span>
        ) : null}
      </span>
      {trailing ? (
        <span className="ml-auto inline-flex shrink-0 items-center gap-1.5 text-label leading-label text-[color:var(--color-text-quaternary)]">
          {trailing}
        </span>
      ) : null}
    </button>
  );
}

function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <p className="px-2.5 pb-1 pt-1.5 text-label leading-label text-[color:var(--color-text-tertiary)]">{children}</p>
  );
}

function Rule() {
  return <div aria-hidden className="mx-1 my-1.5 h-px bg-[color:var(--color-divider)]" />;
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
  const tScreen = useTranslations('settingsScreen');
  const tWorkarounds = useTranslations('topology.workarounds');
  const value = useMapView();
  const [audiencePlain, setAudiencePlain] = useAudiencePlain();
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
  const wordsGroup = useRovingRadioGroup({ value: audiencePlain, values: WORDS_CHOICES, onChange: setAudiencePlain });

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
  // Replay draws a concept's appear ramp, which only Flat has.
  const replayAvailable = value === 'flat';
  const conceptSets = actions?.conceptSets;

  return (
    <div
      ref={boxRef}
      {...transientSurface('menu')}
      data-testid="topology-view-3d-menu"
      data-map-layout-pick=""
      data-state={presence.exiting ? 'closed' : 'open'}
      // A row's command (auto-arrange, a set, a view) frames the map as the fade starts; framed
      // beside a menu that is leaving, the map would rest in the space left of it.
      data-topology-camera-obstacle={presence.exiting ? 'none' : undefined}
      className={cn(
        reducedMotion ? 'overlay-fade-only' : 'overlay-spring-surface',
        presence.exiting && 'pointer-events-none',
        // Row text lines up with the segment's icon; the top clears the bar by 8px. Growing
        // leftward would put it under INDEX.
        'absolute -left-1.5 top-[calc(100%+var(--chrome-group-inset)+1px+8px)] z-40 w-[308px] max-w-[calc(100vw-2rem)] whitespace-normal',
        'rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-elevated)] p-1.5 shadow-[var(--shadow-elevation-2)]',
        // It ends inside the smallest window, and its last rows scroll into reach.
        'max-h-[calc(100dvh-var(--chrome-inset)*2-var(--chrome-tile-size)-8px)] overflow-y-auto overscroll-contain',
      )}
    >
      <SectionLabel>{t('viewMenuShape')}</SectionLabel>
      <div {...group.groupProps} id={groupId} aria-label={t('mapViewAriaLabel')} className="flex flex-col gap-0.5">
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
              trailing={active ? <Check aria-hidden className="size-3.5 text-[color:var(--color-text-primary)]" /> : null}
            />
          );
        })}
      </div>
      <Rule />
      <SectionLabel>{tScreen('viewModeLabel')}</SectionLabel>
      <div {...wordsGroup.groupProps} aria-label={tScreen('viewModeLabel')} className="flex flex-col gap-0.5">
        {WORDS_CHOICES.map((plain, index) => {
          const active = plain === audiencePlain;
          const item = wordsGroup.itemProps(index);
          const Icon = plain ? Type : Code;
          return (
            <MenuRow
              key={plain ? 'general' : 'developer'}
              {...item}
              onClick={() => {
                item.onClick();
                onClose(true);
              }}
              data-testid={`topology-view-menu-words-${plain ? 'general' : 'developer'}`}
              active={active}
              icon={<Icon aria-hidden />}
              label={plain ? tScreen('viewModePlain') : tScreen('viewModeDev')}
              trailing={active ? <Check aria-hidden className="size-3.5 text-[color:var(--color-text-primary)]" /> : null}
            />
          );
        })}
      </div>
      {actions ? (
        <>
          {actions.onManageConceptSets ? (
            <>
              <Rule />
              <SectionLabel>{t('viewMenuSets')}</SectionLabel>
              {conceptSets?.map((set) => (
                <MenuRow
                  key={set.id}
                  data-testid="topology-view-menu-concept-set"
                  icon={<Bookmark aria-hidden />}
                  label={set.name}
                  trailing={set.countLabel}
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
          {actions.recentChanges || actions.history || actions.workarounds ? <Rule /> : null}
          {actions.recentChanges ? (
            <>
              <MenuRow
                data-testid="topology-view-menu-recent"
                aria-pressed={actions.recentChanges.pressed}
                disabled={actions.recentChanges.disabled}
                active={actions.recentChanges.pressed}
                icon={<Sun aria-hidden />}
                label={t('viewMenuRecent')}
                hint={actions.recentChanges.hint}
                trailing={actions.recentChanges.pressed ? <Check aria-hidden className="size-3.5 text-[color:var(--color-text-primary)]" /> : null}
                onClick={runAndClose(actions.recentChanges.onToggle)}
              />
            </>
          ) : null}
          {actions.history ? (
            <MenuRow
              data-testid="topology-view-menu-history"
              icon={<History aria-hidden />}
              label={actions.history.label}
              trailing={<span className="tabular-nums">{actions.history.count}</span>}
              onClick={runAndClose(actions.history.onOpen)}
            />
          ) : null}
          {actions.workarounds ? (
            <MenuRow
              data-testid="topology-view-menu-workarounds"
              aria-pressed={actions.workarounds.pressed}
              active={actions.workarounds.pressed}
              icon={<TriangleAlert aria-hidden />}
              label={tWorkarounds('viewMenuRow')}
              hint={tWorkarounds('viewMenuHint')}
              trailing={actions.workarounds.pressed ? <Check aria-hidden className="size-3.5 text-[color:var(--color-text-primary)]" /> : null}
              onClick={runAndClose(actions.workarounds.onToggle)}
            />
          ) : null}
          <Rule />
          <SectionLabel>{t('viewMenuLayout')}</SectionLabel>
          <MenuRow
            data-testid="topology-auto-arrange"
            data-arranging={actions.arranging ? 'true' : 'false'}
            icon={<RefreshCcw aria-hidden className={cn(actions.arranging && 'motion-safe:animate-spin')} />}
            label={t('relayoutLabel')}
            onClick={runAndClose(actions.onRelayout)}
          />
          {actions.onReplayGrowth ? (
            <MenuRow
              data-testid="topology-replay-growth"
              aria-pressed={actions.growthReplaying ?? false}
              disabled={!replayAvailable && !actions.growthReplaying}
              icon={actions.growthReplaying ? <Square aria-hidden /> : <Play aria-hidden />}
              label={actions.growthReplaying ? t('replayStopLabel') : t('replayLabel')}
              hint={replayAvailable ? t('replayHint') : t('replayUnavailableHint')}
              onClick={runAndClose(actions.onReplayGrowth)}
            />
          ) : null}
          {actions.onOpenDocuments ? (
            <>
              <Rule />
              <MenuRow
                data-testid="map-open-documents"
                icon={<FileText aria-hidden />}
                label={tControls('documentsLabel')}
                onClick={runAndClose(actions.onOpenDocuments)}
              />
            </>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
