import { indexCollapsedPreference } from "@/shared/lib/preferences/index-panel-preference";
import { resolveIndexPanelState, type IndexPanelState } from "@/widgets/topology-index-panel";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type OutsideRealm, enterRealmRouteState, exitRealmRouteState, toggleExpandedParent } from "./url-state";
interface Options {
  expandedParentSlugs: string[];
  expandAllActive: boolean;
  setExpandAllActive: React.Dispatch<React.SetStateAction<boolean>>;
  setRouteState: (updater: Partial<import("@/views/home/model/route-state/url-state").HomeRouteState> | ((current: import("@/views/home/model/route-state/url-state").HomeRouteState) => import("@/views/home/model/route-state/url-state").HomeRouteState), options?: import("@/views/home/model/route-state/use-home-route-state").HomeRouteStateUpdateOptions | undefined) => void;
  setFitViewToken: React.Dispatch<React.SetStateAction<number>>;
  indexState: import("@/widgets/topology-index-panel/lib/index-panel-state").IndexPanelState | null;
  selectedSlug: string | null;
  renderProjects: import("@/entities/docs-vault").FolderProject[];
}
export function useTopologyRouteControls({
  expandedParentSlugs, expandAllActive, setExpandAllActive, setRouteState, setFitViewToken, indexState,
  selectedSlug, renderProjects
}: Options) {
  // Memoised on the joined string for a stable dependency.
  const expandedParentsKey = expandedParentSlugs.join(",");
  const expandedParentSet = useMemo(
    () => new Set(expandedParentsKey ? expandedParentsKey.split(",") : []),
    [expandedParentsKey],
  );
  const handleToggleCluster = useCallback(
    (parentId: string) => {
      if (expandAllActive) {
        setExpandAllActive(false);
        setRouteState((current) => ({ ...current, expandedParents: [] }));
        setFitViewToken((current) => current + 1);
        return;
      }
      setRouteState((current) => ({
        ...current,
        expandedParents: toggleExpandedParent(current.expandedParents, parentId),
      }));
    },
    [expandAllActive, setRouteState, setExpandAllActive, setFitViewToken],
  );
  // Walking from one concept's inside to another's keeps the place the first one was entered from.
  const cameFrom = useRef<{ realmSlug: string; outside: OutsideRealm | null } | null>(null);
  const handleEnterRealm = useCallback(
    (slug: string) => {
      setExpandAllActive(false);
      setRouteState((current) => {
        const kept = current.realmSlug === null ? null : cameFrom.current;
        cameFrom.current = {
          realmSlug: slug,
          outside: current.realmSlug === null
            ? { selectedSlug: current.selectedSlug, expandedParents: current.expandedParents }
            : kept?.realmSlug === current.realmSlug ? kept.outside : null,
        };
        return enterRealmRouteState(current, slug);
      });
    },
    [setExpandAllActive, setRouteState],
  );
  const handleExitRealm = useCallback(() => {
    setRouteState((current) => exitRealmRouteState(current, cameFrom.current?.realmSlug === current.realmSlug ? cameFrom.current.outside : null));
  }, [setRouteState]);
  // INDEX is the default left occupant: localStorage holds the preference and `?index=` wins
  // (`resolveIndexPanelState`).
  const indexPanelCollapsedStored = indexCollapsedPreference.use();
  const indexPreference: IndexPanelState = resolveIndexPanelState(
    indexState,
    indexPanelCollapsedStored ? "collapsed" : "expanded",
  );
  // Session-only demotions that never touch the stored preference: the left stack collapses while
  // a datasheet shows (a manual expand wins until the selection ends), and on a map with zero
  // concepts, where INDEX holds nothing and pushes the start checklist aside.
  const [indexManualExpandWhileEmpty, setIndexManualExpandWhileEmpty] = useState(false);
  const setIndexPreference = useCallback(
    (next: IndexPanelState) => {
      indexCollapsedPreference.write(next === "collapsed");
      setRouteState((current) => ({ ...current, indexState: next }));
    },
    [setRouteState],
  );
  // A choice made or put back in Settings shows on the map at once, over what its address says.
  const shownStored = useRef(indexPanelCollapsedStored);
  useEffect(() => {
    if (shownStored.current === indexPanelCollapsedStored) return;
    shownStored.current = indexPanelCollapsedStored;
    const next: IndexPanelState = indexPanelCollapsedStored ? "collapsed" : "expanded";
    setRouteState((current) => (current.indexState === next ? current : { ...current, indexState: next }));
  }, [indexPanelCollapsedStored, setRouteState]);
  const handleIndexCollapse = useCallback(
    () => setIndexPreference("collapsed"),
    [setIndexPreference],
  );
  // `--map-safe-inset-left` assumes INDEX's width, so collapsing flips the
  // attribute `app/globals.css` keys on, invalidates the cached token read (`read-map-tokens.ts`)
  // and re-fits the camera. The effects live below `renderedIndexState`.
  const selectedProject = useMemo(
    () =>
      selectedSlug
        ? (renderProjects.find((p) => p.slug === selectedSlug) ?? null)
        : null,
    [selectedSlug, renderProjects],
  );
  return {
    selectedProject, expandedParentSet,
    setIndexPreference, setIndexManualExpandWhileEmpty, indexPreference, indexManualExpandWhileEmpty,
    handleExitRealm, handleEnterRealm, handleIndexCollapse, handleToggleCluster
  };
}
