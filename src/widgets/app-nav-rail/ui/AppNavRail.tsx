import { useEffect, useState, useSyncExternalStore } from "react";
import type {
  MouseEvent as ReactMouseEvent,
  ReactNode,
} from "react";
import { Link } from '@/shared/ui/routing/link';
import { useNavigate } from '@tanstack/react-router';
import { useCommittedAddress } from '@/shared/lib/navigation/use-committed-address';
import { isMapCanvasRoute, stripLocalePrefix } from '@/shared/lib/navigation/nav-destination';
import { useTranslations } from "use-intl";
import { DESTINATION_ADDRESS, RAIL_ORDER, railGroupStarts } from "@/shared/config/destinations";
import { DESTINATION_ICON } from "@/shared/config/destination-icon";
import { AtlasIcon } from "@/shared/ui/atlas-icon/atlas-icon";
import { cn } from "@/shared/lib/cn";
import { useSlidingIndicator } from "@/shared/motion/use-sliding-indicator";
import { signalNavigationIntent } from "@/shared/lib/navigation/navigation-intent";
import { beginMapNavigation, cancelMapNavigation, useMapNavigationPending } from "@/shared/lib/navigation/map-navigation-pending";
import { navigateWithCrossfade, useCrossfadeTarget } from "@/shared/lib/navigation/route-crossfade";
import {
  withRouteFocus,
  rememberRouteFocusIntent,
} from "@/shared/ui/routing/route-focus-manager";
import { resolveActiveNavRailItem, type AppNavRailItemId } from "../lib/resolve-active-item";
import { isTauriVaultRuntime } from "@/shared/lib/vault-folder/native-vault/tauri-vault-runtime";

/** The runtime never changes after load, so subscribing is a formality — a no-op. */
const subscribeToRuntime = () => () => {};
/** Prerender has no window, so the answer is **unknown** — never assume `false` (web). */
const getServerRuntimeSnapshot = (): boolean | null => null;
import type { NavRailContextAddresses } from "../model/shell-slot-context";
import { AgentUsageTile } from "./AgentUsageTile";
import { controlClass } from '@/shared/ui/control-class';
import { screenPathOf, withSearch, type AppAddress } from '@/shared/lib/navigation/app-address';
import { useHarnessImproveCount } from "../model/use-harness-improve-count";
import { useAudienceFolderBinding } from "../model/use-audience-folder-binding";
import { Tooltip, TooltipProvider } from "@/shared/ui/hints/tooltip";

/** The destinations whose rail tile carries a one-line meaning (`navRail.hints`). */
const RAIL_HINT_IDS: ReadonlySet<AppNavRailItemId> = new Set([
  "map", "architecture", "projects", "library", "forYou", "workStatus", "changes", "git", "agents",
]);

/** Long enough that a pointer crossing the rail raises no hint; moving along it then shows each at once. */
const RAIL_HINT_DELAY_MS = 500;

export interface AppNavRailProps {
  settingsSlot?: ReactNode;
  hidden?: boolean;
  contextAddresses?: NavRailContextAddresses | null;
  gitDirtyCount?: number;
  agentsNoticeCount?: number;
  /** Whether this computer has a coding agent installed; `null` until detection answers, or outside the app. */
  agentInstalled?: boolean | null;
  /**
   * What waits for a person, before Harness: Atlas asks open in this folder's docks and the
   * documents' rows. The rail adds Improve's proposals, so the Needs input tile carries the one
   * count.
   */
  forYouCount?: number;
  /**
   * Runs that belong to a destination, at most one entry per destination: a ring while one runs,
   * a count once they finished and nobody has read them.
   */
  workRuns?: readonly RailWorkRun[];
  visibleDestinations?: ReadonlySet<AppNavRailItemId> | null;
  className?: string;
}

const NO_WORK_RUNS: readonly RailWorkRun[] = [];

/** A fraction in whole percent, floored past float noise so 0.58 reads 58, not 57. */
function wholePercent(fraction: number): number {
  return Math.floor(Math.round(fraction * 1e6) / 1e4);
}

export type RailWorkRun =
  /**
   * `fraction` (0–1) where the run counts against a known total; without it the arc turns.
   * `percent` is the whole percent the run's own card states, so the rail's name says the same.
   */
  | { destination: AppNavRailItemId; state: "running"; fraction?: number; percent?: number }
  | { destination: AppNavRailItemId; state: "waiting"; finished: number }
  | { destination: AppNavRailItemId; state: "finished"; count: number };

interface RailDestination {
  id: AppNavRailItemId;
  address: AppAddress;
  label: string;
  badgeCount?: number;
  /** Read out after the label in place of the bare digit, for a count whose meaning the digit does not say. */
  badgeLabel?: string;
}

function rememberRailRouteFocus(
  event: ReactMouseEvent<HTMLAnchorElement>,
  pathname: string,
): boolean {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  ) {
    return false;
  }
  // Only a click that navigates signals, so a surface with a permanent loop can yield frames
  // (`shared/lib/navigation/navigation-intent.ts`).
  signalNavigationIntent();
  rememberRouteFocusIntent(pathname);
  return true;
}

export function AppNavRail({
  contextAddresses,
  settingsSlot,
  hidden,
  gitDirtyCount = 0,
  agentsNoticeCount = 0,
  agentInstalled = null,
  forYouCount = 0,
  workRuns = NO_WORK_RUNS,
  visibleDestinations = null,
  className,
}: AppNavRailProps) {
  const t = useTranslations("navRail");
  const tWork = useTranslations("workCard");
  const pathname = stripLocalePrefix(useCommittedAddress().pathname);
  const navigate = useNavigate({ from: '/$locale' });
  // The server snapshot is `null` (unknown), so prerendered HTML never asserts the app and the
  // usage tile does not flicker at hydration.
  const desktopRuntime = useSyncExternalStore(
    subscribeToRuntime,
    isTauriVaultRuntime,
    getServerRuntimeSnapshot,
  );
  // Improve's proposals exist only in the app, so only the app reads them. They count on the Needs input
  // tile, and Harness's tile still lands on Improve while any wait.
  const [harnessImproveCount, setHarnessImproveCount] = useState(0);

  const waitingCount = forYouCount + harnessImproveCount;
  const setupTileShown = !visibleDestinations || visibleDestinations.has("agents");
  /** Where Agent setup has no tile, the Agents tile (the board) carries what an install finished elsewhere changed. */
  const setupBadge = !setupTileShown && agentsNoticeCount > 0;
  /** There the Agents tile opens Agent setup while that badge stands or no coding agent is installed. */
  const boardOpensSetup = setupBadge || (!setupTileShown && agentInstalled === false);

  const activeId = resolveActiveNavRailItem(pathname, visibleDestinations);
  const mapEntryPending = useMapNavigationPending() !== null;
  // The mark moves at the press, while the pane still fades: the route changes only once it has.
  const crossfadeTarget = useCrossfadeTarget();
  const shownActiveId: AppNavRailItemId | null = mapEntryPending
    ? "map"
    : crossfadeTarget === null ? activeId : resolveActiveNavRailItem(stripLocalePrefix(crossfadeTarget.split(/[?#]/, 1)[0]!), visibleDestinations);

  const { containerRef, itemRef, indicatorStyle, placed, animated } = useSlidingIndicator(
    shownActiveId,
    "surface-y",
  );

  // Addresses come from `shared/config/destinations` so keyboard navigation and the shortcut sheet
  // share them; the order is `RAIL_ORDER`.
  const byId: Partial<Record<AppNavRailItemId, RailDestination>> = {
    // The code folder's Map label: an organization folder's graph is its map, and the two never share a rail.
    today: { id: "today", address: DESTINATION_ADDRESS.today, label: t("today") },
    organizationMap: { id: "organizationMap", address: DESTINATION_ADDRESS.organizationMap, label: t("map") },
    flow: { id: "flow", address: DESTINATION_ADDRESS.flow, label: t("flow") },
    organization: { id: "organization", address: DESTINATION_ADDRESS.organization, label: t("organization") },
    measures: { id: "measures", address: DESTINATION_ADDRESS.measures, label: t("measures") },
    deliverables: { id: "deliverables", address: DESTINATION_ADDRESS.deliverables, label: t("deliverables") },
    map: { id: "map", address: contextAddresses?.map ?? DESTINATION_ADDRESS.map, label: t("map") },
    changes: { id: "changes", address: DESTINATION_ADDRESS.changes, label: t("changes") },
    projects: { id: "projects", address: contextAddresses?.projects ?? DESTINATION_ADDRESS.projects, label: t("projects") },
    library: { id: "library", address: contextAddresses?.docs ?? DESTINATION_ADDRESS.library, label: t("library") },
    automations: { id: "automations", address: DESTINATION_ADDRESS.automations, label: t("automations") },
    agents: {
      id: "agents",
      address: DESTINATION_ADDRESS.agents,
      label: t("agents"),
      badgeCount: agentsNoticeCount,
    },
    architecture: {
      id: "architecture",
      // With proposals waiting the item lands on them; otherwise Harness's own arrival rule decides.
      address: harnessImproveCount > 0
        ? withSearch(DESTINATION_ADDRESS.architecture, { view: "improve" })
        : DESTINATION_ADDRESS.architecture,
      label: t("architecture"),
    },
    git: { id: "git", address: DESTINATION_ADDRESS.git, label: t("git"), badgeCount: gitDirtyCount },
    forYou: {
      id: "forYou",
      address: DESTINATION_ADDRESS.forYou,
      label: t("forYou"),
      badgeCount: waitingCount,
      badgeLabel: waitingCount > 0 ? t("needsInputBadge", { count: waitingCount }) : undefined,
    },
    workStatus: {
      id: "workStatus",
      address: boardOpensSetup ? DESTINATION_ADDRESS.agents : DESTINATION_ADDRESS.workStatus,
      label: t("workStatus"),
      badgeCount: setupBadge ? agentsNoticeCount : undefined,
    },
  };
  const destinations = RAIL_ORDER.flatMap((id) => {
    const destination = byId[id];
    return destination && (!visibleDestinations || visibleDestinations.has(id)) ? [destination] : [];
  });
  // A gap opens where the group changes, never before the first tile.
  const groupStarts = railGroupStarts(destinations.map(({ id }) => id));

  return (
    <aside
      aria-label={t("ariaLabel")}
      data-testid="app-nav-rail"
      // A wall the toaster centres inside rather than across (`src/shared/ui/toast/toast-walls.ts`).
      data-toast-wall="left"
      data-hidden={hidden ? "true" : "false"}
      className={cn(
        "w-[var(--app-nav-rail-width)] shrink-0 flex-col items-center bg-[color:var(--color-canvas)] flex",
        hidden && "hidden",
        className,
      )}
    >
      {/*
       * The rail's share of the title bar: it holds the macOS window buttons and moves the window.
       * Beside a page's title bar it carries that bar's hairline, so the two read as one bar.
       */}
      <div
        aria-hidden
        data-tauri-drag-region=""
        data-testid="app-nav-rail-title-cell"
        className="h-[var(--app-title-bar-height)] w-full shrink-0 border-[color:var(--color-divider)] group-has-[[data-page-header-bar]]/shell:border-b"
      />
      {/* Only the destinations pane scrolls; the utility tier never shrinks. */}
      <div className="flex min-h-0 w-full flex-1 flex-col items-center border-r border-[color:var(--color-border-soft)] pt-2 pb-3">
      <nav
        aria-label={t("ariaLabel")}
        className="flex w-full min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto overscroll-contain"
      >
        <TooltipProvider delayDuration={RAIL_HINT_DELAY_MS}>
        <ul ref={containerRef} className="relative flex w-full flex-col gap-0.5">
          <span
            aria-hidden
            data-testid="app-nav-rail-active-indicator"
            data-selection-indicator="surface-y"
            data-placed={placed ? "true" : "false"}
            data-animated={animated ? "true" : "false"}
            className="motion-indicator z-0 rounded-card bg-[color:var(--chrome-active-surface)] shadow-[inset_0_0_0_1px_var(--color-indigo-line-a22)]"
            style={indicatorStyle ?? { opacity: 0 }}
          />
          {destinations.map(({ id, address, label, badgeCount: ownBadge, badgeLabel }, index) => {
            const isActive = activeId === id;
            const run = workRuns.find((candidate) => candidate.destination === id) ?? null;
            const badgeCount = run?.state === "finished" ? run.count : ownBadge;
            const badgeSpoken = run ? undefined : badgeLabel;
            const runName = run?.state === "running"
              ? run.fraction === undefined
                ? tWork("railRunning", { destination: label })
                : tWork("railRunningPercent", { destination: label, percent: run.percent ?? wholePercent(run.fraction) })
              : run?.state === "waiting"
                ? run.finished > 0
                  ? tWork("railWaitingAndFinished", { destination: label, count: run.finished })
                  : tWork("railWaiting", { destination: label })
                : run?.state === "finished"
                  ? tWork("railFinished", { destination: label, count: run.count })
                  : undefined;
            const isShownActive = shownActiveId === id;
            const surfacePath = screenPathOf(address);
            const hint = RAIL_HINT_IDS.has(id) ? t(`hints.${id}`) : null;
            const link = (
                <Link
                  {...withRouteFocus(address)}
                  onClick={(event) => {
                    if (!rememberRailRouteFocus(event, surfacePath)) return;
                    // The anchor keeps its href for new tabs, modifier clicks and the keyboard.
                    event.preventDefault();
                    const target = withRouteFocus(address);
                    if (id === "map" && !isMapCanvasRoute(pathname)) {
                      beginMapNavigation(() => void navigate(target), pathname + window.location.search);
                    } else {
                      cancelMapNavigation();
                      navigateWithCrossfade(surfacePath, () => void navigate(target));
                    }
                  }}
                  /*
                   * No `title`: the label is visible under the icon and a native tooltip would
                   * cover it; the hint opens to the rail's right instead.
                   */
                  aria-current={isActive ? "page" : undefined}
                  aria-label={runName}
                  data-testid={`app-nav-rail-item-${id}`}
                  data-work-run={run?.state}
                  data-active={isShownActive ? "true" : "false"}
                  /*
                   * Focus ring so keyboard focus never draws the OS accent colour; ring-inset keeps
                   * the box size.
                   */
                  /*
                   * `py-1`: the compact pitch the rail was measured with at the 1040x720 window
                   * floor (`destination-shortcuts.contract.test.ts` holds the padding).
                   */
                  /*
                   * `border-0`: this borrows `card` only for the focus ring geometry, not its
                   * hairline.
                   */
                  className={controlClass({ shape: "card", className: "group relative w-full flex-col gap-1 border-0 px-0 py-1 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]" })}
                >
                  <span
                    ref={itemRef(id)}
                    /*
                     * Selection changes the ink, never the hue: primary on the sliding surface,
                     * tertiary at rest, secondary under the pointer, each eased rather than cut.
                     */
                    className={cn(
                      "relative flex h-[var(--app-nav-rail-tile-height)] w-[var(--app-nav-rail-tile-width)] items-center justify-center rounded-card transition-colors duration-[var(--motion-base)] ease-[var(--motion-ease)]",
                      isShownActive
                        ? "z-[1] text-[color:var(--color-text-primary)]"
                        : "text-[color:var(--color-text-tertiary)] group-hover:text-[color:var(--color-text-secondary)]",
                    )}
                  >
                    <AtlasIcon
                      name={DESTINATION_ICON[id]}
                      className="h-[var(--app-nav-rail-icon-size)] w-[var(--app-nav-rail-icon-size)]"
                    />
                    {run?.state === "running" || run?.state === "waiting" ? (
                      <RunRing
                        id={id}
                        fraction={run.state === "running" ? run.fraction : undefined}
                        still={run.state === "waiting"}
                      />
                    ) : null}
                    {run?.state === "waiting" ? (
                      <span
                        data-testid={`app-nav-rail-waiting-${id}`}
                        className="absolute -right-0.5 -top-0.5 size-2.5 rounded-full border border-[color:var(--color-amber-source-a30)] bg-[color:var(--color-status-warning)]"
                      />
                    ) : badgeCount ? (
                      // Warning tone for unrecorded changes; caps at `9+` to keep the tile
                      // geometry.
                      <span
                        data-testid={`app-nav-rail-badge-${id}`}
                        aria-hidden={badgeSpoken ? true : undefined}
                        className="absolute -right-1 -top-0.5 grid h-[15px] min-w-[15px] place-items-center rounded-full border border-[color:var(--color-amber-source-a30)] bg-[color:var(--color-amber-source-a14)] px-[3px] text-caption font-[var(--font-weight-strong)] leading-display-tight tabular-nums text-[color:var(--color-status-warning)]"
                      >
                        {badgeCount > 9 ? "9+" : badgeCount}
                      </span>
                    ) : null}
                  </span>
                  <span
                    className={cn(
                      // Leading named explicitly: an arbitrary-length size does not bring its ramp
                      // leading.
                      "text-[length:var(--app-nav-rail-label-size)] leading-caption transition-[color,font-weight] duration-[var(--motion-base)] ease-[var(--motion-ease)]",
                      isShownActive
                        ? "font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]"
                        : "text-[color:var(--color-text-tertiary)] group-hover:text-[color:var(--color-text-secondary)]",
                    )}
                  >
                    {label}
                  </span>
                  {badgeCount && badgeSpoken ? <span className="sr-only">{`, ${badgeSpoken}`}</span> : null}
                </Link>
            );
            const opensGroup = groupStarts.has(index);
            return (
              <li key={id} data-rail-group-start={opensGroup ? "" : undefined} className={cn(opensGroup && "mt-3")}>
                {hint ? (
                  /*
                   * The label says the name; the hint says the job, in one line, on hover and on
                   * keyboard focus, beside the rail so it covers no label.
                   */
                  <Tooltip
                    content={<span data-testid={`app-nav-rail-hint-${id}`}>{hint}</span>}
                    side="right"
                    withProvider={false}
                    panelClassName="max-w-[min(18rem,calc(100vw-6rem))] break-keep leading-label"
                  >
                    {link}
                  </Tooltip>
                ) : link}
              </li>
            );
          })}
        </ul>
        </TooltipProvider>
      </nav>

      <div
        data-testid="app-nav-rail-utility-tier"
        className="mt-auto flex w-full shrink-0 flex-col items-center gap-1 pt-2"
      >
        {/* Only the app runs an agent inside Atlas, so only the app has usage to show. */}
        {desktopRuntime === true ? <AgentUsageTile /> : null}
        {desktopRuntime === true ? <HarnessImproveCount onCount={setHarnessImproveCount} /> : null}
        {/* Only the app's folders have an absolute path to keep a view mode under. */}
        {desktopRuntime === true ? <AudienceFolderBinding /> : null}
        {settingsSlot}
      </div>
      </div>
    </aside>
  );
}

/**
 * A ring around the icon while the destination's run works; it unmounts the moment it ends. With
 * a counted fraction it is an arc from twelve o'clock that eases to each new value; without one, a
 * quarter arc turns. A run waiting on a person holds the arc where it is and goes on from there
 * once answered.
 */
function RunRing({ id, fraction, still = false }: { id: AppNavRailItemId; fraction?: number; still?: boolean }) {
  const counted = fraction !== undefined;
  return (
    <svg
      aria-hidden
      data-testid={`app-nav-rail-ring-${id}`}
      data-ring-fraction={counted ? fraction.toFixed(4) : undefined}
      data-still={still || undefined}
      viewBox="0 0 32 32"
      fill="none"
      className="pointer-events-none absolute left-1/2 top-1/2 size-8 -translate-x-1/2 -translate-y-1/2 overflow-visible"
    >
      <circle cx={16} cy={16} r={14} strokeWidth={1.5} stroke="var(--color-indigo-accent-a12)" />
      <circle
        cx={16}
        cy={16}
        r={14}
        strokeWidth={1.5}
        stroke="var(--color-indigo-accent)"
        strokeLinecap="round"
        pathLength={1}
        strokeDasharray={counted ? "1 1" : "0.25 0.75"}
        strokeDashoffset={counted ? 1 - Math.min(1, Math.max(0, fraction)) : undefined}
        transform="rotate(-90 16 16)"
        // Values arrive four times a second; each eases into the next from where it is drawn.
        className={counted
          ? "transition-[stroke-dashoffset] duration-[var(--motion-slow)] ease-[var(--motion-ease)]"
          : cn("motion-work-spin", still && "[animation-play-state:paused]")}
      />
      {counted ? (
        <>
          {/* A light keeps circling the track, so a slow count still reads as running. */}
          <circle
            cx={16}
            cy={16}
            r={14}
            strokeWidth={1.5}
            stroke="var(--color-indigo-pale-a82)"
            strokeLinecap="round"
            pathLength={1}
            strokeDasharray="0.05 0.95"
            className={cn("motion-run-orbit", still && "[animation-play-state:paused]")}
          />
          <g data-testid={`app-nav-rail-ring-head-${id}`} className="motion-run-head" style={{ transform: `rotate(${Math.min(1, Math.max(0, fraction)) * 360}deg)` }}>
            <circle cx={16} cy={2} r={3.5} fill="var(--color-indigo-accent-a32)" />
            <circle cx={16} cy={2} r={1.75} fill="var(--color-indigo-pale-a95)" />
          </g>
        </>
      ) : null}
    </svg>
  );
}

/** Reads Improve's count where the app's vault session exists, and hands it to the rail. */
function HarnessImproveCount({ onCount }: { onCount: (count: number) => void }) {
  const count = useHarnessImproveCount();
  useEffect(() => onCount(count), [count, onCount]);
  return null;
}

/** Points the view mode at the open folder (`useAudienceFolderBinding`). */
function AudienceFolderBinding() {
  useAudienceFolderBinding();
  return null;
}
