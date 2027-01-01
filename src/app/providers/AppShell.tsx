import { lazy, memo, useCallback, useContext, useEffect, useEffectEvent, useLayoutEffect, useMemo, useState, useSyncExternalStore, type ComponentProps, type ReactNode } from "react";
import { Link } from '@/shared/ui/routing/link';
import { useNavigate } from '@tanstack/react-router';
import { rememberAppScreen } from '@/shared/lib/navigation/last-app-screen';
import { noteScreen } from '@/shared/lib/preferences/last-screen';
import { useCommittedAddress, useCommittedSearchText } from '@/shared/lib/navigation/use-committed-address';
import { useDestinationsOnThisSystem } from "@/shared/lib/navigation/use-destinations-on-this-system";
import { useBackspaceStays } from "@/shared/lib/keyboard/use-backspace-stays";
import { useSelectAllStays } from "@/shared/lib/keyboard/use-select-all-stays";
import { useDestinationShortcuts } from "@/shared/lib/keyboard/use-destination-shortcuts";
import { focusMapCanvasWhenReady } from "@/shared/lib/map-canvas/focus-map-canvas";
import { navigateWithCrossfade } from "@/shared/lib/navigation/route-crossfade";
import { PaneNavigationContext, type PaneNavigation } from "@/shared/lib/navigation/pane-link";
import { FolderCrumbContext } from "@/shared/ui/layout/folder-crumb";
import { TitleBarDragStrip } from "@/shared/ui/layout/title-bar-drag-strip";
import { FolderTitleBar } from "@/shared/ui/layout/page-header-bar";
import { FolderOpen } from "lucide-react";
import { controlClass } from "@/shared/ui/control-class";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { useOffersLeaveWith, useToast } from "@/shared/ui";
import { useTranslations } from "use-intl";
import {
  AppNavRail,
  NavRailShellProvider,
  useNavRailShellValue,
  type RailWorkRun,
} from "@/widgets/app-nav-rail";
import { AppSettingsMenu } from "@/widgets/app-settings-menu";
import { useChangedFileCount } from "@/widgets/git-repository";
import { useArrivingManifest, useDataSourceMode, useLocalVault, useMapAddress, useVaultSessionIdentityScope } from "@/entities/vault-session";
import {
  folderMappingRun,
  isMappingActive,
  isRunActive,
  isScheduledActive,
  stageOf,
  turnScreen,
  isTurnActive,
  libraryRingRun,
  mappedShare,
  mappingFraction,
  type MappingRun,
  useMeaningProgress,
  useWorkRunSnapshot,
  workCardHoldsSeat,
  WorkRunSeat,
} from "@/features/work-run";
import { getTauriVaultRootPath } from "@/shared/lib/vault-folder/native-vault/tauri-vault-runtime";
import { contentsOfFolder } from "@/shared/lib/vault-folder/folder-contents";
import { DESTINATION_ADDRESS, destinationName, destinationsForVaultShape, EXAMPLE_DESTINATIONS, EXAMPLE_RAIL_DESTINATIONS, FOLDER_OPTIONAL_DESTINATIONS, FOLDER_OPTIONAL_RAIL_DESTINATIONS, railDestinationsForVaultShape, type DestinationId } from "@/shared/config/destinations";
import { AppUpdateProvider, UpdateToast, useAppUpdateContext } from "@/features/app-update";
import { isAllProjectsRoute, isMapCanvasRoute, resolveActiveNavDestination, stripLocalePrefix } from "@/shared/lib/navigation/nav-destination";
import { useInstallNotice } from "@/features/agent-install";
import { ProjectTabs, ProjectTabsProvider, VaultSwitchChip } from "@/features/vault-switch";
import { useProjectsDoorAddress } from "@/features/project-data-source";
import { TalkFrame } from "../talk/TalkFrame";
import { PageTalk } from "../talk/page-talk/PageTalk";
import { FeatureSeats } from "./FeatureSeats";
import { FolderGoneNotice } from "./FolderGoneNotice";
import { MenuBarChoices } from "./MenuBarChoices";
import { SilentSuspense } from "@/shared/ui/fallbacks/silent-suspense";
import { WaitingDraftNotice } from "./WaitingDraftNotice";
import { ShellFrame, useShellSetup } from "./ShellFrame";
import { MapNavigationOverlay } from "./MapNavigationOverlay";
import { useHistoryCrossfade } from "./use-history-crossfade";
import { MeaningRunSeat } from "./MeaningRunSeat";
import { ShellKeyboardSurfaces } from "./ShellKeyboardSurfaces";
import { StatusBarSeat } from "./StatusBarSeat";
import { NewWorktreeSeat } from "./NewWorktreeSeat";
import { NextWaitingSeat } from "./NextWaitingSeat";
import { ColdStartCover } from "./ColdStartCover";
import { VaultOpeningStage, vaultOpeningWords, type VaultOpeningWords } from "./VaultOpeningStage";
import { FolderScreen } from "./FolderScreen";
import { useSteadyFolderShape } from "./use-steady-folder-shape";
import { beginMapNavigation, cancelMapNavigation, landMapNavigationFocus, useMapNavigationPending } from "@/shared/lib/navigation/map-navigation-pending";
import { useHydrated } from "@/shared/lib/render-timing/use-hydrated";
import { LibraryFolderMirror, LibraryRoundsProvider } from "@/views/library";
import { TeachFolderFollower } from "@/views/teach-ai";
import { useForYouCount } from "@/views/for-you";
import { addressSearch, screenPathOf } from "@/shared/lib/navigation/app-address";
import { pressedHandTalk } from "@/shared/lib/navigation/session-arrival";
import { sameDoor } from "@/shared/lib/agent-chat/open-where-waiting";
import { doorOfHandTalk, MacHandAtWork, useDestinationsHere } from "@/features/mac-hand";
import { seatAsker, seatConversation } from "@/features/workarounds-fix";
import { TalkContext } from "@/widgets/agent-talk-panel";

const NewFolderDialog = lazy(() => import("./asked-dialogs").then((module) => ({ default: module.NewFolderDialog })));
const PickedCodeProjectDialog = lazy(() => import("./asked-dialogs").then((module) => ({ default: module.PickedCodeProjectDialog })));
const PickedProjectsWindow = lazy(() => import("@/views/pick-projects").then((module) => ({ default: module.PickedProjectsWindow })));
const AllProjectsCrumb = lazy(() => import("@/views/all-projects").then((module) => ({ default: module.AllProjectsCrumb })));
const OpenChoiceFollower = lazy(() => import("@/views/all-projects").then((module) => ({ default: module.OpenChoiceFollower })));

/** Stays true once `value` was: what it mounts keeps its leaving motion and its late outcome. */
function useWasEverTrue(value: boolean): boolean {
  const [was, setWas] = useState(value);
  if (value && !was) setWas(true);
  return was || value;
}

function PickedCodeProjectSeat() {
  const { pickedCodeProject } = useLocalVault("pickedCodeProject");
  const asked = useWasEverTrue(pickedCodeProject !== null);
  return asked ? <SilentSuspense><PickedCodeProjectDialog /></SilentSuspense> : null;
}

function PickedProjectsSeat() {
  const { pickedProjects } = useLocalVault("pickedProjects");
  const asked = useWasEverTrue(pickedProjects !== null);
  return asked ? <SilentSuspense><PickedProjectsWindow /></SilentSuspense> : null;
}

export function AppShell({ children }: { children: ReactNode }) {
  useShellSetup();
  return (
    <NavRailShellProvider>
      {/*
        One updater wiring for the notice and the settings check: its timers are the automatic
        checks, so a second mount would tick twice. The settings sheet is inside the rail, so
        this provider sits outside it.
      */}
      <AppUpdateProvider>
        {/*
          The Library's rounds clock lives above every route, once: a second mount would
          tick twice and could open two adapters for one pass.
        */}
        <LibraryRoundsProvider>
          <LibraryFolderMirror />
          <TeachFolderFollower />
          <ShellColumn>{children}</ShellColumn>
        </LibraryRoundsProvider>
      </AppUpdateProvider>
    </NavRailShellProvider>
  );
}

/** The map's own address, and the app's first one, which opens it. */
const IS_MAP = /^\/(topology\/?)?$/;

function ShellColumn({ children }: { children: ReactNode }) {
  const navigate = useNavigate({ from: '/$locale' });
  const pathname = stripLocalePrefix(useCommittedAddress().pathname);
  useHistoryCrossfade();
  /* A sheet needs its frame: a screen with no rail beside it (the first run) is the whole window. */
  const railHidden = useRailHidden(pathname);
  /* The switcher's New opens the New steps here: a feature cannot import the widget that holds them. */
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const newFolderAsked = useWasEverTrue(newFolderOpen);
  const openNewFolder = useCallback(() => setNewFolderOpen(true), []);
  const closeNewFolder = useCallback(() => setNewFolderOpen(false), []);
  /* A code project's new map is where its first draft is written, as the picked-code confirm goes. */
  const landOnMap = useCallback(() => void navigate(DESTINATION_ADDRESS.map), [navigate]);
  const destination = resolveActiveNavDestination(pathname);
  const isGit = destination === "git";
  // This computer is the same with any folder, so without one it asks for none.
  const asksForFolder = destination !== "thisComputer";
  const folderCrumb = useMemo(() => <FolderCrumb isGit={isGit} asks={asksForFolder} onNew={openNewFolder} />, [asksForFolder, isGit, openNewFolder]);
  const folderScope = useVaultSessionIdentityScope();
  const automationsBusy = useRailWorkRuns().rail.some((run) => run.destination === "automations");
  const shownSlug = useCommittedSearchText('slug');
  const mapPending = useMapNavigationPending();
  const isMapPending = mapPending !== null;
  const busy = mapPending !== null && !mapPending.isPageLive;
  // The commit that ends the wait has lifted `inert` off the page: the canvas can take focus now.
  useLayoutEffect(() => {
    if (!isMapPending) landMapNavigationFocus();
  }, [isMapPending]);
  const paneNavigation = useMemo<PaneNavigation>(() => ({
    pathname,
    crossfadeTo: (href, navigatePane) => {
      cancelMapNavigation();
      navigateWithCrossfade(href, navigatePane);
    },
  }), [pathname]);

  return (
    <ProjectTabsProvider isShown={isGit}>
    <FolderCrumbContext.Provider value={folderCrumb}>
    <ColdStartCover pathname={pathname} />
    <ShellFrame
      rail={<AppNavRailSlot />}
      beside={<PaneNavigationContext.Provider value={paneNavigation}><PageTalk pathname={pathname} /><TalkFrame /></PaneNavigationContext.Provider>}
      overlay={<MapNavigationOverlay />}
      busy={busy}
      placeKey={`${folderScope}:pane:${pathname}:${shownSlug ?? ''}`}
      isMap={IS_MAP.test(pathname)}
      isSheet={!railHidden}
      footer={
        /* Owned by the shell so every screen surfaces an update and a long run. */
        <>
          {railHidden ? null : <StatusBarSeat pathname={pathname} />}
          {railHidden ? null : <NewWorktreeSeat />}
          {railHidden ? null : <NextWaitingSeat />}
          <FolderGoneNotice />
          <WaitingDraftNotice />
          <MeaningRunSeat />
          <WorkRunSeat />
          <FeatureSeats />
          <MenuBarChoices />
          <AppUpdateSurface />
        </>
      }
    >
      <PaneNavigationContext.Provider value={paneNavigation}>
        <VaultRouteIdentityBoundary pathname={pathname}>
          <FolderScreen pathname={pathname} busy={automationsBusy ? AUTOMATIONS_BUSY : undefined}>{children}</FolderScreen>
        </VaultRouteIdentityBoundary>
      </PaneNavigationContext.Provider>
    </ShellFrame>
    {newFolderAsked ? (
      <SilentSuspense>
        <NewFolderDialog open={newFolderOpen} onClose={closeNewFolder} onCodeCreated={landOnMap} />
      </SilentSuspense>
    ) : null}
    </FolderCrumbContext.Provider>
    </ProjectTabsProvider>
  );
}

/** The open folder at the start of the title bar; before a folder is open, the way to choose one. Git shows several as tabs. */
function FolderCrumb({ isGit, asks, onNew }: { isGit: boolean; asks: boolean; onNew: () => void }) {
  const vault = useLocalVault("handle", "manifest", "partialTotal", "status");
  const hydrated = useHydrated();
  const opening = vault.status === "opening" || vault.status === "loading";
  if (hydrated && !(opening && vault.handle) && !vault.manifest && !vault.partialTotal) return asks ? <NoFolderCrumb /> : null;
  return (
    <>
      <SilentSuspense><AllProjectsCrumb /></SilentSuspense>
      {isGit ? <ProjectTabs onNew={onNew} /> : <VaultSwitchChip onNew={onNew} />}
    </>
  );
}

function isLocaleRoot(pathname: string): boolean {
  const localPath = stripLocalePrefix(pathname);
  return localPath === "/";
}

/**
 * In the installed app a folder load or switch shows the opening pane until `load()` publishes the
 * new manifest (on the map, until a concept arrives), and a same-vault refresh keeps its pixels.
 *
 * A route change is deliberately not a case: a neutral pane there replaces the departing screen
 * React would keep, and leaves blank frames. `local-vault-route-identity.spec.ts` proves the
 * identity; `rail-stays-painted.spec.ts` keeps the neutral pane off route changes.
 */
function VaultRouteIdentityBoundary({
  pathname,
  children,
}: {
  pathname: string;
  children: ReactNode;
}) {
  const navigate = useNavigate({ from: '/$locale' });
  const vault = useLocalVault("handle", "isReloadingSameVault", "manifest", "partialTotal", "recentVaults", "restoreAttempted", "status");
  const hydrated = useHydrated();
  const destination = resolveActiveNavDestination(pathname);
  const workbenchDestination = !isLocaleRoot(pathname) && destination !== null;
  const isAll = isAllProjectsRoute(pathname);
  const arriving = useArrivingManifest();
  const mapHasArrived = isMapCanvasRoute(pathname) && arriving !== null && contentsOfFolder(arriving).shape.map;
  const localReady = vault.status === "loaded" || vault.isReloadingSameVault === true || mapHasArrived;
  const localLoadPending =
    hydrated &&
    (vault.status === "opening" || vault.status === "loading") &&
    !localReady;
  const sourceOnlyDestination = destination !== null && FOLDER_OPTIONAL_DESTINATIONS.has(destination);
  // Resolve the remembered folder before exposing controls that a restore would replace. A
  // destination that needs a folder waits too: until the restore answers, `status` is still
  // 'idle', so the route would draw an empty, unbusy screen that the opening is about to replace.
  const sourceRestorePending =
    hydrated && (sourceOnlyDestination || workbenchDestination) && !localReady && !vault.restoreAttempted;
  const desktopWithoutVault = hydrated && workbenchDestination && !sourceOnlyDestination && !isAll && !vault.manifest && !vault.partialTotal;

  useEffect(() => {
    // Another folder chosen before the last one had arrived leaves none held, with one on its way.
    if (!desktopWithoutVault || localLoadPending || !vault.restoreAttempted) return;
    void navigate({ to: "/$locale/", replace: true });
  }, [desktopWithoutVault, localLoadPending, navigate, vault.restoreAttempted]);

  if (!isAll && (localLoadPending || sourceRestorePending)) {
    return <VaultOpeningPane words={vaultOpeningWords(vault, pathname)} pathname={pathname} reserveRail={!vault.manifest && !vault.partialTotal} />;
  }
  if (desktopWithoutVault) {
    return (
      <div
        data-testid="vault-route-identity-pending"
        data-route-loading="true"
        aria-busy="true"
        className="min-h-full bg-[color:var(--color-canvas)]"
      />
    );
  }

  return children;
}

/**
 * A folder that is opening says so, and names it once the read has started.
 *
 * The previous folder is not kept on screen, so it is never drawn as if it were the new one.
 * It enters on `RouteLoadingFallback`'s 400ms anti-flash delay (`route-loading-in`), and it is
 * not `<main>`, so `RouteFocusManager` does not send focus into a pane about to be replaced.
 */
function VaultOpeningPane({ words, reserveRail, pathname }: { words: VaultOpeningWords; reserveRail: boolean; pathname: string }) {
  const tRail = useTranslations("navRail");
  // The page to come is named where its own bar will name it.
  const destination = resolveActiveNavDestination(pathname);
  return (
    <div
      data-testid="vault-route-identity-pending"
      data-route-loading="true"
      aria-busy="true"
      className="flex min-h-full flex-1 bg-[color:var(--color-canvas)]"
    >
      {reserveRail ? (
        <div
          aria-hidden
          data-testid="vault-opening-rail-reserve"
          className="w-[var(--app-nav-rail-width)] shrink-0 flex-col bg-[color:var(--color-canvas)] flex"
        >
          <div className="h-[var(--app-title-bar-height)] shrink-0" />
        </div>
      ) : null}
      <div className="flex min-w-0 flex-1 flex-col">
        <FolderTitleBar title={destination === null ? null : tRail(destinationName(destination))} />
        <div className="relative min-h-0 flex-1">
          <VaultOpeningStage {...words} delayed />
        </div>
      </div>
    </div>
  );
}

const isSourceOnlyDestination = (pathname: string): boolean => FOLDER_OPTIONAL_DESTINATIONS.has(resolveActiveNavDestination(pathname)!) || isAllProjectsRoute(pathname);

/**
 * Prerendered HTML freezes "no folder yet" and `/` is where that is not yet known, so its rail is
 * hidden until the page hydrates: showing it for the first frame would flash it at a first run.
 * `useHydrated()` forces a re-render because hydration does not repair a `lg:hidden` baked in
 * prerender.
 */
function useRailHidden(pathname: string): boolean {
  const { hidden } = useNavRailShellValue();
  const vault = useLocalVault("manifest", "partialTotal");
  const hydrated = useHydrated();
  if (hidden || (!hydrated && isLocaleRoot(pathname))) return true;
  return hydrated && !vault.manifest && !vault.partialTotal && !isSourceOnlyDestination(pathname);
}

function AppNavRailSlot() {
  const { settingsSlot } = useNavRailShellValue();
  const navigate = useNavigate({ from: '/$locale' });
  const address = useCommittedAddress();
  const pathname = stripLocalePrefix(address.pathname);
  useEffect(() => rememberAppScreen(address.pathname, address.searchString), [address]);
  const dataSourceMode = useDataSourceMode();
  const vault = useLocalVault("example", "handle", "isReloadingSameVault", "manifest", "partialTotal", "recentVaults", "restoreAttempted", "status");
  const mapAddress = useMapAddress();
  /*
   * The Projects door opens the selected project when there is one. The rail, its shortcut and the
   * mobile tab bar all read this hook, or they disagree about where one destination leads.
   */
  const projectsDoorAddress = useProjectsDoorAddress();

  const hydrated = useHydrated();
  const desktopWithoutVault = hydrated && !vault.manifest && !vault.partialTotal;

  // Agents (`/agents`) is where a finished install is seen; its tile counts it until then.
  const installNotice = useInstallNotice(resolveActiveNavDestination(pathname) === "agents");
  const { rail: workRuns, meaningRunId } = useRailWorkRuns();

  // The `G` keys reach every destination the folder earns; the rail draws fewer tiles
  // (`railDestinationsForVaultShape`), so a codebase folder's Automations and Domains have a key and no tile.
  const rootPath = vault.handle ? getTauriVaultRootPath(vault.handle) ?? null : null;
  const vaultShape = useSteadyFolderShape(rootPath, vault.manifest ? contentsOfFolder(vault.manifest).shape : null, Boolean(vault.manifest) && !vault.partialTotal);
  const folderDestinations = useMemo(() => (vault.example ? EXAMPLE_DESTINATIONS : destinationsForVaultShape(vaultShape)), [vault.example, vaultShape]);
  const visibleDestinations = useDestinationsOnThisSystem(useDestinationsHere(desktopWithoutVault ? FOLDER_OPTIONAL_DESTINATIONS : folderDestinations));
  const screen = resolveActiveNavDestination(pathname);
  const screenOfFolder = vault.manifest && !vault.example && screen && visibleDestinations.has(screen) ? screen : null;
  useEffect(() => {
    if (rootPath && screenOfFolder) noteScreen(rootPath, screenOfFolder);
  }, [rootPath, screenOfFolder]);
  const automationsBusy = workRuns.some((run) => run.destination === "automations");
  const railDestinations = useMemo(
    () => (vault.example ? EXAMPLE_RAIL_DESTINATIONS : railDestinationsForVaultShape(vaultShape, automationsBusy ? AUTOMATIONS_BUSY : undefined)),
    [vault.example, vaultShape, automationsBusy],
  );
  // Only the codebase rail draws Needs you, so only there is its count read.
  const forYouShown = Boolean(vault.manifest) && railDestinations.has("forYou");
  const forYouCount = useForYouCount(forYouShown ? rootPath : null, vault.manifest);
  // The whole repository's changed files, which the Git screen's bar and lists count too.
  const gitDirtyCount = useChangedFileCount(rootPath, vault.manifest);

  useOffersLeaveWith(rootPath);
  const toast = useToast();
  const tShortcutRows = useTranslations("searchWidgets.shortcuts.rows");

  useBackspaceStays();
  useSelectAllStays();
  useDestinationShortcuts({
    navigate: (address, id) => {
      if (id === "map" && !isMapCanvasRoute(pathname)) {
        beginMapNavigation(() => void navigate(address), pathname + window.location.search, true);
        return;
      }
      cancelMapNavigation();
      if (id === "map" || resolveActiveNavDestination(pathname) === id) void navigate(address);
      else navigateWithCrossfade(screenPathOf(address), () => void navigate(address));
      /* The canvas needs focus before arrow keys walk it (`shared/lib/map-canvas/focus-map-canvas.ts`). */
      if (id === "map") focusMapCanvasWhenReady();
    },
    onBlockedByOverlay: () => {
      toast.show(tShortcutRows("navBlockedByOverlay"), "info");
    },
    addressOverrides: { map: mapAddress, ...(projectsDoorAddress ? { projects: projectsDoorAddress } : {}) },
    visible: visibleDestinations,
  });

  // The shell fills the utility tier by default so no page can forget it; git is a
  // destination, not a tile here.
  const utilityTier = (
    <>
      <HandAtWork pathname={pathname} />
      {settingsSlot ?? <AppSettingsMenu mode={dataSourceMode} triggerVariant="rail-tile" />}
    </>
  );
  const sourceOnly = desktopWithoutVault && isSourceOnlyDestination(pathname);
  const shownDestinations = useDestinationsOnThisSystem(useDestinationsHere(sourceOnly ? FOLDER_OPTIONAL_RAIL_DESTINATIONS : railDestinations));
  const railHidden = useRailHidden(pathname);

  return (
    <>
      <WorkRunRail
        meaningRunId={meaningRunId}
        settingsSlot={utilityTier}
        hidden={railHidden}
        contextAddresses={{ map: mapAddress }}
        gitDirtyCount={gitDirtyCount}
        agentsNoticeCount={installNotice.count}
        forYouCount={forYouCount}
        workRuns={workRuns}
        visibleDestinations={shownDestinations}
      />
      {/*
        `?` and ⌘K follow the rail, for the reason the `G` keys do above: the keys the shortcut
        sheet teaches on every screen are answered wherever the rail stands, and nowhere it does
        not. Screens that answer a key themselves claim it (`ShellKeyboardSurfaces`).
      */}
      <ShellKeyboardSurfaces disabled={railHidden} />
      {/* Without the rail's top cell the window needs another grip. */}
      {railHidden ? <TitleBarDragStrip /> : null}
      <PickedCodeProjectSeat />
      <PickedProjectsSeat />
      <SilentSuspense><OpenChoiceFollower /></SilentSuspense>
    </>
  );
}

/** The app an agent works in, over the settings: a press opens its conversation where that stands. */
function HandAtWork({ pathname }: { pathname: string }) {
  const navigate = useNavigate({ from: '/$locale' });
  const talkScreens = useContext(TalkContext)?.screens;
  const open = (conversation: string) => {
    const door = doorOfHandTalk(conversation);
    if (door === null) return;
    const talk = talkScreens?.isOnShow() ? talkScreens.read()?.offer : undefined;
    if (talk?.door && sameDoor(talk.door, door)) {
      // The app's own talk stands beside this screen already.
      seatConversation(conversation);
      if (!talk.isPanelOpen) talkScreens?.press('flies');
      return;
    }
    seatAsker(door, null);
    // A screen on show keeps what its address holds; one the door names more closely may be another of its kind.
    if (pathname !== screenPathOf(door) || Object.keys(addressSearch(door)).length > 0) void navigate(door);
  };
  const pressed = useSyncExternalStore(pressedHandTalk.subscribe, pressedHandTalk.read, pressedHandTalk.read);
  const arrive = useEffectEvent((conversation: string) => {
    pressedHandTalk.write(null);
    // A conversation no panel holds runs in a terminal of Work.
    if (doorOfHandTalk(conversation) === null) void navigate({ to: '/$locale/work-status/' });
    else open(conversation);
  });
  useEffect(() => {
    if (pressed !== null) arrive(pressed);
  }, [pressed]);
  return <MacHandAtWork onOpen={open} />;
}

/**
 * Changes only when a run's phase or card does; the meaning run's fraction joins in `WorkRunRail`.
 * An Unverified or Organization turn rings its own screen's row: Unverified's is Review's tile.
 */
function useRailWorkRuns(): { rail: RailWorkRun[]; meaningRunId: number | null } {
  const snapshot = useWorkRunSnapshot();
  const folder = useVaultSessionIdentityScope();
  return useMemo(() => {
    const rail: RailWorkRun[] = [];
    const ring = libraryRingRun(snapshot, folder);
    let scheduledRunning = false;
    let scheduledUnseen = 0;
    let libraryWaiting = false;
    let libraryUnseen = 0;
    const screens = { unverified: { running: false, waiting: false, unseen: 0 }, organization: { running: false, waiting: false, unseen: 0 }, measures: { running: false, waiting: false, unseen: 0 }, flow: { running: false, waiting: false, unseen: 0 }, deliverables: { running: false, waiting: false, unseen: 0 } };
    /** What an agent reads for Review rings the same tile as a turn of its Unverified tab. */
    const review = screens.unverified;
    for (const entry of snapshot.runs.values()) {
      if (entry.run.folder !== folder) continue;
      const screen = entry.kind === "turn" ? turnScreen(entry.run) : "library";
      if (entry.kind === "scheduled" && stageOf(entry.run) === "review") {
        if (isScheduledActive(entry.run)) review.running = true;
        else if (entry.run.unseen) review.unseen += 1;
        continue;
      }
      if (entry.kind === "turn" && screen !== "library") {
        const seat = screens[screen];
        if (entry.run.phase === "asking") seat.waiting = true;
        else if (isTurnActive(entry.run)) seat.running = true;
        else if (entry.run.unseen) seat.unseen += 1;
      } else if (entry.kind === "check") {
        if (!isRunActive(entry.run) && entry.run.unseen) libraryUnseen += 1;
      } else if (entry.kind === "turn") {
        if (entry.run.phase === "asking") libraryWaiting = true;
        else if (!isTurnActive(entry.run) && entry.run.unseen) libraryUnseen += 1;
      } else if (entry.kind === "scheduled") {
        if (isScheduledActive(entry.run)) scheduledRunning = true;
        else if (entry.run.unseen) scheduledUnseen += 1;
      }
    }
    if (libraryWaiting) rail.push({ destination: "library", state: "waiting", finished: libraryUnseen });
    else if (ring) rail.push({ destination: "library", state: "running" });
    else if (libraryUnseen > 0) rail.push({ destination: "library", state: "finished", count: libraryUnseen });
    // A mapping run carries the open folder's root path, as the map's conversation keys it.
    const mapping = snapshot.folderRoot === null ? null : mappingRailRun(folderMappingRun(snapshot, snapshot.folderRoot));
    if (mapping) rail.push(mapping);
    for (const screen of ["unverified", "organization", "measures", "flow", "deliverables"] as const) {
      const seat = screens[screen];
      const destination = screen === "unverified" ? "changes" : screen;
      if (seat.waiting) rail.push({ destination, state: "waiting", finished: seat.unseen });
      else if (seat.running) rail.push({ destination, state: "running" });
      else if (seat.unseen > 0) rail.push({ destination, state: "finished", count: seat.unseen });
    }
    // On a codebase folder's rail this ring or count brings the Automations tile back until it settles.
    if (scheduledRunning) rail.push({ destination: "automations", state: "running" });
    else if (scheduledUnseen > 0) rail.push({ destination: "automations", state: "finished", count: scheduledUnseen });
    return { rail, meaningRunId: ring?.kind === "meaning" && !libraryWaiting ? ring.run.id : null };
  }, [folder, snapshot]);
}

/** The destinations a scheduled run keeps on the codebase rail while it runs or waits to be read. */
const AUTOMATIONS_BUSY: ReadonlySet<DestinationId> = new Set(["automations"]);

const RailView = memo(AppNavRail);

/**
 * A mapping run rings the map tile, never the Library's: its fraction while a request runs, the
 * waiting mark while it asks, and one result to read once it ended until its card is closed.
 */
function mappingRailRun(run: MappingRun | null): RailWorkRun | null {
  if (!run) return null;
  if (run.phase === "asking") return { destination: "map", state: "waiting", finished: 0 };
  if (isMappingActive(run)) {
    const fraction = mappingFraction(run);
    return fraction === null
      ? { destination: "map", state: "running" }
      : {
        destination: "map",
        state: "running",
        fraction: Math.round(fraction * RING_STEPS) / RING_STEPS,
        percent: mappedShare(run)?.percent,
      };
  }
  return run.card === "closed" ? null : { destination: "map", state: "finished", count: 1 };
}

/** The ring's fraction in thousandths: finer than a pixel of its arc, coarse enough to skip a redraw. */
const RING_STEPS = 1_000;

/**
 * The rail with the meaning run's fraction on its ring. The figures reach this leaf alone, at most
 * four times a second, so the shell and the slot above never redraw on a count.
 */
function WorkRunRail({ workRuns, meaningRunId, ...props }: ComponentProps<typeof AppNavRail> & { meaningRunId: number | null }) {
  const progress = useMeaningProgress();
  const measured = meaningRunId !== null && progress?.runId === meaningRunId ? progress.fraction : null;
  const fraction = measured === null ? null : Math.round(measured * RING_STEPS) / RING_STEPS;
  const rail = useMemo(
    () => (fraction === null
      ? workRuns
      : workRuns?.map((run) => (run.destination === "library" && run.state === "running" ? { ...run, fraction } : run))),
    [workRuns, fraction],
  );
  return <RailView {...props} workRuns={rail} />;
}

/**
 * Reads the shared update state machine from `AppUpdateProvider`; see the comment there. A run's
 * card holds the seat first, and the update takes it once that card closes.
 */
function AppUpdateSurface() {
  const update = useAppUpdateContext();
  const workCardShown = workCardHoldsSeat(useWorkRunSnapshot());
  if (!update) return null;
  return (
    <UpdateToast
      phase={update.phase}
      hidden={update.noticeHidden || workCardShown}
      onInstall={update.install}
      onRestart={update.restart}
      onDismiss={update.dismiss}
      onHide={update.hide}
      onReturnFocus={focusSettingsTrigger}
    />
  );
}

function focusSettingsTrigger() {
  const triggers = document.querySelectorAll<HTMLElement>('[data-testid="app-settings-trigger"]');
  [...triggers].find((trigger) => trigger.getClientRects().length > 0)?.focus();
}

function NoFolderCrumb() {
  const t = useTranslations("vaultSwitch");
  return (
    <Link
      to="/$locale/"
      data-testid="vault-open-chip"
      title={t("choose.openOntology")}
      className={controlClass({ shape: "row", size: "sm", tone: "secondary", hoverSurface: "lift", hoverInk: "strong", className: "w-auto gap-1.5" })}
    >
      <FolderOpen size={ICON_SIZE.sm} aria-hidden className="shrink-0" />
      <span data-open-folder-label className="whitespace-nowrap">{t("choose.openOntology")}</span>
    </Link>
  );
}
