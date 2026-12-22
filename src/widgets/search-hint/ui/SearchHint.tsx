import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import { useTranslations } from 'use-intl';
import { ChevronDown, ListTree, Map as MapIcon, Search } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { ChromeDivider, ChromeGroup, ChromeSegment } from '@/shared/ui/controls/chrome-group';
import { focusWithoutTooltip } from '@/shared/ui/hints/tooltip';
import { useMapView } from '@/shared/lib/preferences/map-view-preferences';
import { View3dMenu, viewMessageKey, type ViewMenuActions } from './View3dMenu';
import { holdFor } from '@/shared/lib/scheduling/delays';

interface Props {
  onOpenSearch: () => void;
  onRelayout: () => void;
  onToggleExpandAll?: () => void;
  allExpanded?: boolean;
  density?: 'default' | 'compact-focus';
  /**
   * In selected-node focus the popover takes input priority; below xl this lane
   * hides, or the toolbar overlaps the 352px detail panel.
   */
  phoneFocusSuppressed?: boolean;
  /**
   * Below `md` the expanded INDEX is a full-bleed sheet; with it open this lane
   * withdraws, as the utility lane does, or its top edge pokes out above the sheet.
   */
  phoneSheetSuppressed?: boolean;
  /**
   * Placement inside the map's top toolbar. `TopologyCommandChrome` owns position, insets and
   * the INDEX and inspector reserves; this lane only shrinks.
   */
  className?: string;
  /** The bar's first segment: the open folder's switcher; below `lg` no chrome names the folder. */
  folderSegment?: ReactNode;
  /** Before a folder is open, the way to open one takes the folder's place at every width. */
  openFolderSegment?: ReactNode;
  /** The recent-changes lens, the second "draw" segment after View. */
  recentSegment?: ReactNode;
  /** Everything the View menu offers beyond the map shape. */
  viewMenu?: Omit<ViewMenuActions, 'onRelayout' | 'arranging'>;
  /** The View segment, which the saved concept sets list hangs from when the menu hands over. */
  viewSegmentRef?: RefObject<HTMLButtonElement | null>;
  pathChip?: ReactNode;
  realmChip?: ReactNode;
  trailChip?: ReactNode;
  /** The active concept set and what it offers: a mode you are in, with its own exit. */
  conceptSetChip?: ReactNode;
  /** A count the map can show as a lens (the workarounds chip), after the bar. */
  lensChip?: ReactNode;
  /** Search, View and the layout actions have nothing to act on before the first concept. */
  mapHasNoConcepts?: boolean;
}

const subscribe = () => () => {};
const getIsMac = () => /Mac|iPhone|iPad|iPod/i.test(navigator.userAgent);
const getIsMacServer = () => false;
const ARRANGE_FEEDBACK_MS = 950;

/**
 * The map's command bar, one surface for one job (identity, find, draw): the folder, Search,
 * View and what is to review, then the context chips of a mode you are in. A segment gives up its
 * word when the toolbar it stands in names it in `data-toolbar-folded`.
 */
export function SearchHint({
  onOpenSearch,
  onRelayout,
  onToggleExpandAll,
  allExpanded = false,
  density = 'default',
  phoneFocusSuppressed = false,
  phoneSheetSuppressed = false,
  className,
  folderSegment,
  openFolderSegment,
  recentSegment,
  viewMenu,
  viewSegmentRef,
  pathChip,
  realmChip,
  trailChip,
  conceptSetChip,
  lensChip,
  mapHasNoConcepts = false,
}: Props) {
  const t = useTranslations('searchWidgets.hint');
  const tControls = useTranslations('topology.controls');
  const isMac = useSyncExternalStore(subscribe, getIsMac, getIsMacServer);
  const currentView = useMapView();
  const view3d = currentView === 'neural';
  const [viewMenuOpen, setViewMenuOpen] = useState(false);
  const viewAnchorRef = useRef<HTMLDivElement | null>(null);
  const viewSegmentOwnRef = useRef<HTMLButtonElement | null>(null);
  const viewMenuId = useId();
  const [arranging, setArranging] = useState(false);
  const compact = density === 'compact-focus';
  const viewName = t(`view3dChoice.${viewMessageKey(currentView)}`);

  useEffect(() => {
    if (!arranging) return;
    const timer = holdFor(() => setArranging(false), ARRANGE_FEEDBACK_MS);
    return () => timer();
  }, [arranging]);

  const viewSegment = viewSegmentRef ?? viewSegmentOwnRef;

  const tools = !mapHasNoConcepts;
  const contextChips = realmChip || pathChip || trailChip;

  return (
    <div
      /*
       * An item of the toolbar box, not a self-centred overlay: sharing one box with the activity
       * group makes this lane yield instead of drawing over it.
       */
      className={cn(
        'pointer-events-none max-w-full min-w-0 shrink grow basis-0',
        phoneFocusSuppressed && !realmChip
          ? 'hidden xl:block'
          : phoneSheetSuppressed
            ? 'block'
            : undefined,
        className,
      )}
      data-testid="topology-search-action-lane"
      data-search-lane-density={density}
      data-phone-focus-utility-contract={
        phoneFocusSuppressed ? (realmChip ? 'scope-return-remains-visible' : 'hidden-below-xl-while-node-popover-owns-focus') : undefined
      }
      data-phone-sheet-utility-contract={
        phoneSheetSuppressed ? 'hidden-below-md-while-index-sheet-owns-surface' : undefined
      }
    >
      <div data-toolbar-lane="" className="flex min-w-0 items-center gap-[var(--topology-chrome-gap)] justify-start">
        <ChromeGroup
          aria-label={tControls('commandBarAriaLabel')}
          data-testid="map-command-bar"
          data-chrome-group="identity-find-draw"
          // Only the folder's name shrinks, once everything beside it has folded.
          className={cn('pointer-events-auto min-w-0 shrink', phoneFocusSuppressed && realmChip && 'hidden xl:inline-flex')}
        >
          {folderSegment ? (
            // Below `lg` no chrome names the folder, as in a page's title bar.
            <div className="flex min-w-[calc(8ch+3.75rem)] items-center [&_[data-chrome-segment]]:shrink [&>div]:min-w-0 [&>div]:shrink" data-testid="topology-folder-chip">
              {folderSegment}
              <ChromeDivider />
            </div>
          ) : openFolderSegment ? (
            <>
              {openFolderSegment}
              <ChromeDivider />
            </>
          ) : null}
          {tools ? (
            <>
              <ChromeSegment
                field
                onClick={onOpenSearch}
                data-testid="topology-concept-search"
                icon={<Search aria-hidden />}
                kbd={isMac ? '⌘K' : 'CtrlK'}
                // The cap stands at the field's end; the field widens with the window from `xl` while the toolbar
                // folds nothing, unless a panel crowds the bar.
                className={cn(
                  '[&>[data-chip-kbd]]:ml-auto group-data-[toolbar-folded~=search-word]/map-toolbar:[&>[data-chip-label]]:hidden group-data-[toolbar-folded~=search-key]/map-toolbar:[&>[data-chip-kbd]]:hidden',
                  !compact && 'xl:group-data-[toolbar-fold=0]/map-toolbar:min-w-[168px] 2xl:group-data-[toolbar-fold=0]/map-toolbar:min-w-[216px]',
                )}
                aria-label={t('searchAriaLabel')}
                title={t('searchTitle')}
              >
                {t('searchLabel')}
              </ChromeSegment>
              <ChromeDivider />
              {/* `viewAnchorRef` hands the shared wrapper to the menu so a segment press is not
                  "outside", or the segment closes and reopens the menu in one batch. */}
              <div ref={viewAnchorRef} className="relative flex items-center" data-lane-popover={viewMenuOpen ? 'open' : undefined}>
                <ChromeSegment
                  ref={viewSegment}
                  onClick={() => setViewMenuOpen((open) => !open)}
                  // A disclosure of a labelled radiogroup and its rows, not a menu: `aria-haspopup="menu"`
                  // would promise menu items and arrow keys the rows do not have.
                  aria-expanded={viewMenuOpen}
                  aria-controls={viewMenuId}
                  data-testid="topology-view-3d"
                  data-view-3d={view3d ? 'true' : 'false'}
                  data-map-view={currentView}
                  // The replay row closes the menu as it starts, so the segment says it is running.
                  data-growth-replaying={viewMenu?.growthReplaying ? 'true' : 'false'}
                  active={viewMenuOpen}
                  icon={<MapIcon aria-hidden />}
                  badge={
                    <>
                      {viewMenu?.recentChanges?.pressed ? (
                        // The folded Recent changes lens is on: the View segment carries its mark.
                        <span
                          aria-hidden
                          data-testid="topology-view-recent-mark"
                          className="size-1.5 shrink-0 rounded-full bg-[color:var(--color-text-secondary)]"
                        />
                      ) : null}
                      <ChevronDown aria-hidden className="-ml-0.5 size-3 shrink-0 text-[color:var(--color-text-quaternary)]" />
                    </>
                  }
                  aria-label={`${t('mapViewAriaLabel')}: ${viewName}`}
                  title={t('view3dPickerHelp', { view: viewName })}
                >
                  <span className="group-data-[toolbar-folded~=view-word]/map-toolbar:hidden">{t('viewLabel')}{' '}</span>
                  <span
                    className={cn(
                      'font-[var(--font-weight-signature)]',
                      viewMenuOpen ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]',
                    )}
                  >
                    {viewName}
                  </span>
                </ChromeSegment>
                <View3dMenu
                  open={viewMenuOpen}
                  onClose={(returnFocus) => {
                    setViewMenuOpen(false);
                    if (returnFocus) focusWithoutTooltip(viewSegment.current);
                  }}
                  anchorRef={viewAnchorRef}
                  groupId={viewMenuId}
                  actions={{
                    ...viewMenu,
                    arranging,
                    onRelayout: () => {
                      setArranging(true);
                      onRelayout();
                    },
                  }}
                />
              </div>
            </>
          ) : null}
          {recentSegment}
          {onToggleExpandAll ? (
            <ChromeSegment
              onClick={onToggleExpandAll}
              aria-pressed={allExpanded}
              aria-label={`${t(allExpanded ? 'collapseAllLabel' : 'expandAllLabel')} — ${t(allExpanded ? 'collapseAllAriaLabel' : 'expandAllAriaLabel')}`}
              title={t(allExpanded ? 'collapseAllTitle' : 'expandAllTitle')}
              data-testid="topology-expand-all"
              icon={<ListTree aria-hidden />}
              active={allExpanded}
            >
              {t(allExpanded ? 'collapseAllLabel' : 'expandAllLabel')}
            </ChromeSegment>
          ) : null}
        </ChromeGroup>
        {tools ? lensChip : null}
        {contextChips ? (
          // The modes you are in, each with its own exit, then where you have been; a mode's label
          // truncates last (full text in hover and accessible name).
          <div
            className="flex min-w-0 items-center gap-[var(--topology-chrome-gap)]"
            data-testid="topology-status-chip-group"
          >
            {realmChip}
            {phoneFocusSuppressed && realmChip ? <div className="hidden xl:contents">{pathChip}{trailChip}</div> : <>{pathChip}{trailChip}</>}
          </div>
        ) : null}
        {conceptSetChip}
      </div>
    </div>
  );
}
