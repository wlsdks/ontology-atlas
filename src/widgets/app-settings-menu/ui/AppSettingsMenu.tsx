import { lazy, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { answerEscapeInLayer } from '@/shared/lib/overlays/escape-layers';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import { useLocale, useTranslations } from 'use-intl';
import { useNavigate } from '@tanstack/react-router';
import { cn } from '@/shared/lib/cn';
import { keyName } from '@/shared/lib/keyboard/command-key';
import { OPEN_SETTINGS_EVENT, useSurfaceRequest, useSurfacesCloseRequest } from '@/shared/lib/keyboard/surface-requests';
import { useDialogFocusTrap } from '@/shared/lib/overlays/use-dialog-focus-trap';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { usePanelPresence } from '@/shared/lib/render-timing/use-presence';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { useRailNames } from '@/shared/lib/preferences/rail-names';
import { RailTileLabel } from '@/shared/ui/controls/rail-tile-label';
import { focusWithoutTooltip } from '@/shared/ui/hints/tooltip';
import { CloseButton } from '@/shared/ui/controls/close-button';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { withRouteFocus } from '@/shared/ui/routing/route-focus-manager';
import { transientSurface } from '@/shared/ui/surfaces/transient-surface';

import { SETTINGS_CATALOG, settingsEntryOf } from '../model/catalog';
import { resolveSettingsSection } from '../model/settings-sections';
import {
  groupSettingsResults,
  listSettings,
  type SettingsSearchItem,
} from '../model/settings-search';
import { AgentActivitySettings } from './agent-setup/AgentActivitySettings';
import { SilentSuspense } from '@/shared/ui/fallbacks/silent-suspense';
import { settingRowFocusTarget } from '@/shared/ui/settings/setting-change';
import { Arriving, FeatureSettings, SETTINGS_ARRIVING_ATTRIBUTE } from './FeatureSettings';
import { AboutPane } from './panes/AboutPane';
import { AgentsPane } from './panes/AgentsPane';
import { LibraryPane } from './panes/LibraryPane';
import { MapPane } from './panes/MapPane';
import { AdvancedPane } from './panes/AdvancedPane';
import { PrivacyLead, PrivacyPane } from './panes/PrivacyPane';
import { ScreenPane } from './panes/ScreenPane';
import { FollowNewTaskProjects, NewTaskFileNote, NewTaskPane } from './panes/NewTaskPane';
import { WorkshopPane } from './panes/WorkshopPane';
import { WorkspacePane } from './panes/WorkspacePane';
import { SettingsNav, useSettingsSearchItems } from './SettingsNav';
import {
  orderedSettingsResults,
  SettingsChangedOnlyToggle,
  SettingsSearchField,
  SettingsSearchResults,
  useSettingsSearchCursor,
} from './settings-search-controls';
import { SettingsChangedList } from './settings-changed-list';
import { markLandedRow, SettingsPaneHead } from './settings-primitives';
import { useSettingsTriggerLabel } from './use-settings-trigger-label';
import { readStoredJson, removeStoredText, writeStoredJson } from '@/shared/lib/preferences/preference-storage/browser-storage';
import type { SettingId, SettingsSectionId } from '@/shared/lib/settings/settings-entry';
import { startsTasks } from '@/shared/lib/started-work/starts-tasks';
import { resetChangedSettings, useChangedSettingIds } from '@/shared/lib/settings/setting-preference';

/** It draws a terminal, whose library no other pane needs. */
const TerminalSettingsPane = lazy(() => import('./panes/TerminalSettingsPane'));

type SettingsTriggerVariant = 'header-pill' | 'rail-tile' | 'chrome-tile';

/** What stands above the sheet: the shared `Dialog`'s modal box and its scrim, and a notice. */
const LAYERS_ABOVE = '[aria-modal="true"], [data-overlay-spring], [data-sonner-toast]';

const SETTINGS_LOCALE_FOCUS_KEY = 'ontology-atlas:settings-locale-focus';
const SETTINGS_LOCALE_FOCUS_MAX_AGE_MS = 10_000;

interface SettingsLocaleFocusIntent {
  locale: string;
  triggerVariant: SettingsTriggerVariant;
  section?: string;
  createdAt: number;
}

function rememberSettingsLocaleFocus(
  locale: string,
  triggerVariant: SettingsTriggerVariant,
  section: SettingsSectionId,
) {
  const intent: SettingsLocaleFocusIntent = { locale, triggerVariant, section, createdAt: Date.now() };
  writeStoredJson(SETTINGS_LOCALE_FOCUS_KEY, intent, 'session');
}

/**
 * Reads the intent left by a language switch: the pane to reopen on, or `null`. `canConsume` is
 * asked first because several instances are mounted and only the visible one may take it.
 */
function consumeSettingsLocaleFocus(
  locale: string,
  triggerVariant: SettingsTriggerVariant,
  canConsume: () => boolean,
): SettingsSectionId | null {
  const stored = readStoredJson(SETTINGS_LOCALE_FOCUS_KEY, 'session');
  if (stored === undefined) return null;
  const intent: Partial<SettingsLocaleFocusIntent> =
    stored !== null && typeof stored === 'object' ? stored : {};
  const age = Date.now() - Number(intent.createdAt);
  if (!Number.isFinite(age) || age < 0 || age > SETTINGS_LOCALE_FOCUS_MAX_AGE_MS) {
    removeStoredText(SETTINGS_LOCALE_FOCUS_KEY, 'session');
    return null;
  }
  if (intent.locale !== locale || intent.triggerVariant !== triggerVariant) return null;
  if (!canConsume()) return null;
  removeStoredText(SETTINGS_LOCALE_FOCUS_KEY, 'session');
  return resolveSettingsSection(intent.section) ?? 'screen';
}

interface AppSettingsScreenControls {
  indexCollapsed: boolean;
  onIndexCollapsedChange: (next: boolean) => void;
}

export interface AppSettingsMenuProps {
  mode: 'no-folder' | 'local';
  open?: boolean;
  onOpenChange?: (next: boolean) => void;
  /** The map's INDEX default; the Map pane draws that row only where the map injects it. */
  screenControls?: AppSettingsScreenControls;
  triggerVariant?: SettingsTriggerVariant;
}

/**
 * The single settings surface: a modal sheet whose left list groups panes by where their values
 * live, with search at its head. ⌘K yields to the palette, and Escape stops propagation so it
 * does not reach the map's Esc dismissal order.
 */
export function AppSettingsMenu({
  mode,
  open: openProp,
  onOpenChange,
  screenControls,
  triggerVariant = 'header-pill',
}: AppSettingsMenuProps) {
  const t = useTranslations('nav.settingsMenu');
  // A dismissed notice leaves this quiet sign until a check says the app is current.
  const { label: triggerLabel, pendingVersion } = useSettingsTriggerLabel();
  const locale = useLocale();
  const navigate = useNavigate({ from: '/$locale' });
  const [internalOpen, setInternalOpen] = useState(false);
  const [animateSection, setAnimateSection] = useState(false);
  const [query, setQuery] = useState('');
  const [changedOnly, setChangedOnly] = useState(false);
  /** The row a press led to, for a pane that has to unfold it; another pane or closing forgets it. */
  const [landsOn, setLandsOn] = useState<SettingId | null>(null);
  const isControlled = openProp !== undefined;
  const open = isControlled ? openProp : internalOpen;
  const setOpen = useCallback(
    (next: boolean) => {
      if (!next) {
        // Closed while a language switch is still arriving, the panel stays closed.
        removeStoredText(SETTINGS_LOCALE_FOCUS_KEY, 'session');
        setAnimateSection(false);
        setQuery('');
        setChangedOnly(false);
        setLandsOn(null);
      }
      if (isControlled) onOpenChange?.(next);
      else setInternalOpen(next);
    },
    [isControlled, onOpenChange],
  );
  const [section, setSection] = useState<SettingsSectionId>('screen');
  const pendingSettingRef = useRef<SettingId | null>(null);
  // A landing on the pane already shown changes no section, so the tick re-runs the landing.
  const [landingTick, setLandingTick] = useState(0);
  const landAgain = useCallback(() => setLandingTick((tick) => tick + 1), []);
  const reducedMotion = usePrefersReducedMotion();
  const detailsRef = useRef<HTMLDetailsElement | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const paneRef = useRef<HTMLDivElement | null>(null);
  const scrimPressRef = useRef(false);
  const navRef = useRef<HTMLElement | null>(null);
  const focusIntent = useFocusIntent();
  const closePanel = (returnFocus = true) => {
    setOpen(false);
    if (!returnFocus) return;
    focusIntent.step(() => {
      if (!triggerRef.current) return false;
      // The name beside the tile would take the next Escape from the screen the sheet closed onto.
      focusWithoutTooltip(triggerRef.current);
      return true;
    });
  };
  const panelRef = useDialogFocusTrap<HTMLDivElement>({
    open,
    onEscape: () => closePanel(),
    initialFocus: 'container',
    // closePanel owns the return target so ⌘K can yield focus to the palette.
    restoreFocus: false,
  });
  const titleId = useId();
  const listId = useId();

  const searchItems = useSettingsSearchItems();
  const changedIds = useChangedSettingIds(SETTINGS_CATALOG);
  const changedSet = useMemo(() => new Set(changedIds), [changedIds]);
  const changedSections = useMemo(
    () => new Set(changedIds.flatMap((id) => settingsEntryOf(id)?.section ?? [])),
    [changedIds],
  );
  const searching = query.trim() !== '';
  const listing = searching || changedOnly;
  const listed = listing ? listSettings(searchItems, query, changedOnly ? changedSet : null) : [];
  const groups = groupSettingsResults(listed);
  const ordered = orderedSettingsResults(groups);
  const cursor = useSettingsSearchCursor(ordered);

  const settingsPresence = usePanelPresence(open);

  useEffect(() => {
    if (detailsRef.current) detailsRef.current.open = open;
    if (open) {
      navRef.current
        ?.querySelector<HTMLElement>('[aria-current="page"]')
        ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    }
  }, [open]);

  const triggerVisible = () => triggerRef.current !== null && triggerRef.current.offsetParent !== null;

  /*
   * The trigger may mount hidden (the rail waits while the remembered folder restores), so the
   * intent is not taken at mount: the observer fires each time the trigger's box changes, and the
   * first time this instance is on screen it takes the intent and reopens.
   */
  useEffect(() => {
    const trigger = triggerRef.current;
    if (!trigger) return undefined;
    const watch = new ResizeObserver(() => {
      const reopen = consumeSettingsLocaleFocus(locale, triggerVariant, triggerVisible);
      if (!reopen) return;
      watch.disconnect();
      setSection(reopen);
      setOpen(true);
    });
    watch.observe(trigger);
    return () => watch.disconnect();
  }, [locale, triggerVariant, setOpen]);

  useSurfaceRequest(OPEN_SETTINGS_EVENT, ({ settingId }) => {
    if (!triggerVisible()) return false;
    const entry = settingId === undefined ? undefined : settingsEntryOf(settingId);
    if (entry) {
      pendingSettingRef.current = entry.id;
      setQuery('');
      setChangedOnly(false);
      setSection(entry.section);
      setLandsOn(entry.id);
      landAgain();
      if (!open) setOpen(true);
      return true;
    }
    if (open) searchRef.current?.focus();
    else setOpen(true);
    return true;
  });

  useEffect(() => {
    if (!open) return;
    const handleMouseDown = (event: MouseEvent) => {
      const target = event.target as Node;
      // The overlay is portalled to body, so a press inside it is not inside `details`.
      if (detailsRef.current?.contains(target) || overlayRef.current?.contains(target)) return;
      // They portal to body: a press in a pane's dialog, or on a notice's Undo, leaves the sheet open.
      if (target instanceof Element && target.closest(LAYERS_ABOVE)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', handleMouseDown);
    return () => document.removeEventListener('mousedown', handleMouseDown);
  }, [open, setOpen]);

  useEffect(() => {
    const id = pendingSettingRef.current;
    if (!id || listing || !open) return undefined;
    const pane = paneRef.current;
    const row = pane?.querySelector<HTMLElement>(`[data-setting-id="${id}"]`);
    // The row may stand in a group that still loads; its arrival runs this again.
    if (!row && pane?.querySelector(`[${SETTINGS_ARRIVING_ATTRIBUTE}]`)) return undefined;
    pendingSettingRef.current = null;
    if (!pane || !row) {
      pane?.scrollTo?.({ top: 0 });
      return undefined;
    }
    row.scrollIntoView?.({ block: 'nearest' });
    settingRowFocusTarget(row)?.focus({ preventScroll: true });
    return markLandedRow(row, reducedMotion);
  }, [section, listing, open, landingTick, reducedMotion]);

  const leave = () => closePanel(false);
  useSurfacesCloseRequest(open, leave);

  const showSection = (next: SettingsSectionId) => {
    setQuery('');
    setChangedOnly(false);
    setLandsOn(null);
    if (next === section) return;
    setAnimateSection(true);
    setSection(next);
  };

  const openResult = (item: SettingsSearchItem) => {
    const address = SETTINGS_CATALOG.find((entry) => entry.id === item.id)?.address;
    if (address) {
      leave();
      void navigate(withRouteFocus(address));
      return;
    }
    pendingSettingRef.current = item.id;
    landAgain();
    showSection(item.section);
    setLandsOn(item.id);
  };

  const resetListedChanges = () => {
    const shown = new Set(listed.map((item) => item.id));
    resetChangedSettings(SETTINGS_CATALOG.filter((entry) => shown.has(entry.id)));
    searchRef.current?.focus();
  };

  const isIconAlone = useRailNames() === 'icons' && triggerVariant === 'rail-tile';
  const trigger = (
    <summary
      ref={triggerRef}
      aria-label={triggerLabel}
      aria-expanded={open}
      title={isIconAlone ? undefined : t('triggerTitle')}
      data-testid="app-settings-trigger"
      data-trigger-variant={triggerVariant}
      onClick={(event) => {
        event.preventDefault();
        setOpen(!open);
      }}
      className={cn(
        'relative list-none transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)] focus-visible:ring-inset [&::-webkit-details-marker]:hidden',
        triggerVariant === 'rail-tile'
          ? 'flex h-[var(--app-nav-rail-tile-height)] w-[var(--app-nav-rail-tile-width)] items-center justify-center rounded-card text-[color:var(--color-text-tertiary)] transition-[color,background-color,transform] duration-[var(--motion-base)] ease-[var(--motion-ease)] hover:text-[color:var(--color-text-secondary)] active:translate-y-px active:bg-[color:var(--color-overlay-3)]'
          : triggerVariant === 'chrome-tile'
            ? 'flex size-[var(--chrome-tile-size)] items-center justify-center rounded-[var(--chrome-radius)] border border-[color:var(--chrome-border)] bg-[color:var(--chrome-surface)] text-[color:var(--color-text-tertiary)] shadow-[var(--chrome-shadow)] hover:border-[color:var(--color-border-strong)] hover:bg-[color:var(--color-overlay-2)] hover:text-[color:var(--color-text-primary)]'
            : 'inline-flex h-8 items-center justify-center gap-1.5 rounded-chip border border-[color:var(--color-border-soft)] px-2 text-[color:var(--color-text-tertiary)] hover:border-[color:var(--color-border-strong)] hover:text-[color:var(--color-text-primary)]',
        // As wide as the entries above it, so its label stands in line with theirs and it is no harder to hit.
        isIconAlone && 'w-full active:bg-transparent',
      )}
    >
      <AtlasIcon
        name="settings"
        size={triggerVariant === 'header-pill' ? ICON_SIZE.md : undefined}
        className={
          triggerVariant === 'rail-tile'
            ? 'h-[var(--app-nav-rail-utility-icon-size)] w-[var(--app-nav-rail-utility-icon-size)]'
            : triggerVariant === 'chrome-tile'
              ? 'size-[var(--topology-chrome-icon-size)]'
              : undefined
        }
      />
      {pendingVersion ? (
        <span
          aria-hidden
          data-testid="app-settings-update-badge"
          className={cn('rail-status-dot-in pointer-events-none absolute top-1.5 right-1.5 size-1.5 rounded-full bg-[color:var(--color-indigo-accent)]', isIconAlone && 'right-3.5')}
        />
      ) : null}
      {triggerVariant === 'header-pill' ? (
        <span className="font-mono text-label uppercase tracking-[var(--tracking-caps-08)] inline">
          {t('settingsLabel')}
        </span>
      ) : null}
    </summary>
  );

  return (
    <details
      ref={detailsRef}
      open={open}
      className={cn('group relative shrink-0', isIconAlone && 'w-full')}
      onKeyDown={(event) => {
        const command = event.metaKey || event.ctrlKey;
        if (command && event.key.toLowerCase() === 'k') {
          closePanel(false);
          return;
        }
        if (command && event.key === ',' && open) {
          event.preventDefault();
          searchRef.current?.focus();
        }
      }}
    >
      {isIconAlone ? (
        <RailTileLabel
          name={t('settingsLabel')}
          keys={[keyName('⌘'), ',']}
          testId="app-settings-trigger-label"
        >
          {trigger}
        </RailTileLabel>
      ) : trigger}
      {/* `open ||` first, so the portal mounts in the opening commit and the trap finds the panel. */}
      {(open || settingsPresence.mounted) && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={overlayRef}
              className={`${settingsPresence.exiting ? 'app-settings-scrim-out' : 'app-settings-scrim-in'} fixed inset-0 z-40 flex items-center justify-center overflow-hidden bg-[color:var(--color-backdrop-strong)] p-6`}
              aria-hidden={settingsPresence.exiting || undefined}
              inert={settingsPresence.exiting || undefined}
              {...transientSurface('sheet')}
              data-testid="app-settings-overlay"
              onMouseDown={(event) => {
                scrimPressRef.current = event.target === event.currentTarget;
                // WebKit would hand focus to `<body>`, outside the trap and Escape.
                if (scrimPressRef.current) event.preventDefault();
              }}
              onClick={(event) => {
                const pressedOnScrim = scrimPressRef.current;
                scrimPressRef.current = false;
                if (pressedOnScrim && event.target === event.currentTarget) closePanel();
              }}
            >
              {startsTasks() ? <FollowNewTaskProjects /> : null}
              <div
                ref={panelRef}
                // eslint-disable-next-line no-restricted-syntax -- a hand-built modal not yet moved to Dialog
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                data-surface-role="settings-dock"
                tabIndex={-1}
                onKeyDown={answerEscapeInLayer}
                className={`${settingsPresence.exiting ? 'app-settings-panel-out' : 'app-settings-panel-in'} relative flex h-[min(var(--dialog-h-xl),calc(100dvh-5rem))] w-[min(var(--dialog-w-xl),calc(100vw-6rem))] focus:outline-none flex-col overflow-hidden rounded-panel border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)] text-body shadow-[var(--shadow-elevation-3)]`}
                data-testid="app-settings-popover"
              >
                <div className="flex min-h-0 flex-1 flex-row" data-testid="app-settings-body">
                  <SettingsNav
                    navRef={navRef}
                    heading={
                      <div className="sticky left-0 flex min-w-0 items-center gap-2 px-1 min-h-6 pb-1">
                        <AtlasIcon name="settings" size={ICON_SIZE.md} className="shrink-0 text-[color:var(--color-indigo-accent)]" />
                        <h2
                          id={titleId}
                          className="truncate text-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]"
                        >
                          {t('title')}
                        </h2>
                      </div>
                    }
                    shownSection={listing ? null : section}
                    onSelect={showSection}
                    changedSections={changedSections}
                    searchField={
                      <SettingsSearchField
                        value={query}
                        onValueChange={setQuery}
                        listId={listId}
                        activeId={changedOnly ? null : cursor.active?.id ?? null}
                        expanded={searching && !changedOnly}
                        onMove={cursor.move}
                        onOpen={() => {
                          if (!changedOnly && cursor.active) openResult(cursor.active);
                        }}
                        inputRef={searchRef}
                        trailing={
                          <SettingsChangedOnlyToggle
                            on={changedOnly}
                            count={changedIds.length}
                            onToggle={() => {
                              setAnimateSection(true);
                              setChangedOnly((on) => !on);
                            }}
                          />
                        }
                      />
                    }
                  />

                  <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                  <div
                    ref={paneRef}
                    key={listing ? 'search' : section}
                    className={cn(
                      'min-h-0 min-w-0 flex-1',
                      section === 'terminal' && !listing ? 'flex overflow-hidden' : 'grid content-start gap-6 overflow-y-auto p-4 pt-6 pr-14 pb-8 pl-8',
                      animateSection && 'settings-section-in',
                      section === 'newTask' && !listing && 'max-[1100px]:pr-12 max-[1100px]:pl-6',
                    )}
                    onAnimationEnd={(event) => {
                      if (event.target === event.currentTarget) setAnimateSection(false);
                    }}
                    data-testid={listing ? 'app-settings-pane-search' : `app-settings-pane-${section}`}
                  >
                    {changedOnly ? (
                      <SettingsChangedList
                        items={listed}
                        query={query}
                        listId={listId}
                        matchesInAll={searching && listed.length === 0 ? listSettings(searchItems, query, null).length : 0}
                        onSearchAll={() => {
                          setChangedOnly(false);
                          searchRef.current?.focus();
                        }}
                        onOpen={openResult}
                        onResetAll={resetListedChanges}
                        onRowReset={() => searchRef.current?.focus()}
                      />
                    ) : listing ? (
                      <SettingsSearchResults
                        query={query}
                        groups={groups}
                        listId={listId}
                        activeId={cursor.active?.id ?? null}
                        onOpen={openResult}
                        onPoint={cursor.point}
                      />
                    ) : section === 'terminal' ? (
                      <SilentSuspense waiting={<Arriving onArrive={landAgain} />}><TerminalSettingsPane landsOn={landsOn} head={<SettingsPaneHead testId="app-settings-pane-head" title={t('section.terminal')} description={t('sectionPurpose.terminal')} />} /></SilentSuspense>
                    ) : (
                      <>
                        <SettingsPaneHead
                          testId="app-settings-pane-head"
                          title={t(`section.${section}`)}
                          description={t(`sectionPurpose.${section}`)}
                          note={section === 'privacy' ? <PrivacyLead /> : section === 'newTask' ? <NewTaskFileNote /> : undefined}
                        />
                        {section === 'screen' ? (
                          <ScreenPane
                            onClose={closePanel}
                            onLocaleSwitchStart={(next) => rememberSettingsLocaleFocus(next, triggerVariant, section)}
                          />
                        ) : section === 'map' ? (
                          <MapPane screenControls={screenControls} onClose={closePanel} />
                        ) : section === 'workshop' ? (
                          <WorkshopPane onClose={leave} />
                        ) : section === 'newTask' ? (
                          <NewTaskPane onArrive={landAgain} />
                        ) : section === 'library' ? (
                          <LibraryPane />
                        ) : section === 'notify' ? (
                          <AgentActivitySettings />
                        ) : section === 'agents' ? (
                          <AgentsPane onClose={leave} />
                        ) : section === 'privacy' ? (
                          <PrivacyPane onShowSection={showSection} onClose={leave} />
                        ) : section === 'workspace' ? (
                          <WorkspacePane mode={mode} onClose={leave} />
                        ) : section === 'advanced' ? (
                          <AdvancedPane />
                        ) : (
                          <AboutPane onLeave={leave} />
                        )}
                        <FeatureSettings section={section} onArrive={landAgain} />
                      </>
                    )}
                  </div>
                  </div>
                </div>
                <div className="absolute right-3 top-5">
                  <CloseButton label={t('closeLabel')} onClick={() => closePanel()} />
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </details>
  );
}
