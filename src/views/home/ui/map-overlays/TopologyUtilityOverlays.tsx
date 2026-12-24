import { lazy } from "react";
import { SilentSuspense } from "@/shared/ui/fallbacks/silent-suspense";
import type { useTopologyAuthoring } from "../../model/authoring/use-topology-authoring";
import type { useTopologyNavigationActions } from "../../model/use-topology-navigation-actions";
import type { useTopologyPreferences } from "../../model/use-topology-preferences";
import { holdsSeveralProjects, MapLineKey } from "../map-readouts/TopologyScopeReadout";
import type { useTopologyRouteControls } from "../../model/route-state/use-topology-route-controls";


const MountedGlobalSearch = lazy(() => import("@/widgets/global-search").then((m) => ({ default: m.MountedGlobalSearch })));

import { docsVaultAddress } from "@/entities/docs-vault";
import { focusMapCanvasWhenReady } from "@/shared/lib/map-canvas/focus-map-canvas";
const ShortcutSheet = lazy(() => import("@/widgets/shortcut-sheet").then((m) => ({ default: m.ShortcutSheet })));
const DocsQuickDrawer = lazy(() => import("@/widgets/docs-quick-drawer").then((m) => ({ default: m.DocsQuickDrawer })));

interface TopologyUtilityOverlaysProps {
  /** Every concept of the folder, which decides the lines its map can draw. */
  concepts: readonly { kind: string }[] | null | undefined;
  ontologySearchOpen: boolean;
  setOntologySearchOpen: React.Dispatch<React.SetStateAction<boolean>>;
  shortcutsOpen: boolean;
  setShortcutsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  docsDrawerOpen: boolean;
  setDocsDrawerOpen: React.Dispatch<React.SetStateAction<boolean>>;
  topologyRouteControls: Pick<ReturnType<typeof useTopologyRouteControls>, "selectedProject">;
  topologyNavigationActions: Pick<ReturnType<typeof useTopologyNavigationActions>, "handleSelect">;
  topologyPreferences: Pick<ReturnType<typeof useTopologyPreferences>, "neural" | "hexBoard">;
  topologyAuthoring: Pick<ReturnType<typeof useTopologyAuthoring>, "createNodeOpen" | "closeCreateNode">;
  /** Absent while nobody beside the map can answer. */
  onAskAgent?: (query: string) => void;
}

export function TopologyUtilityOverlays({
  concepts,
  ontologySearchOpen, setOntologySearchOpen, shortcutsOpen, setShortcutsOpen, docsDrawerOpen,
  setDocsDrawerOpen, topologyAuthoring, topologyNavigationActions, topologyRouteControls, topologyPreferences, onAskAgent,

}: TopologyUtilityOverlaysProps) {
  const { createNodeOpen, closeCreateNode } = topologyAuthoring;
  const { handleSelect } = topologyNavigationActions;
  const { selectedProject } = topologyRouteControls;
  // The create card stands where the found concept's panel would, and keeps what was typed for its return.
  const selectFound = (id: string) => {
    if (createNodeOpen) closeCreateNode();
    handleSelect(id, { exitPath: 'when-complete' });
  };

  return (<>
    <SilentSuspense>
      <MountedGlobalSearch
        onMap
        onAskAgent={onAskAgent}
        onSelectionFocus={(keyboard) => { focusMapCanvasWhenReady(keyboard); }}
        open={ontologySearchOpen}
        onOpenChange={setOntologySearchOpen}
        onSelectNode={(node) => selectFound(node.id)}
        onSelectProject={(project) => selectFound(project.slug)}
      />
    </SilentSuspense>
    <SilentSuspense>
      <ShortcutSheet
        open={!createNodeOpen && shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
        returnFocusSelector={'[data-testid="topology-shortcuts-help-button"]'}
        mapLines={topologyPreferences.hexBoard ? null : <MapLineKey view={topologyPreferences.neural ? "neural" : "flat"} projectLines={holdsSeveralProjects(concepts ?? [])} />}
      />
    </SilentSuspense>
    <SilentSuspense>
      <DocsQuickDrawer
        open={!createNodeOpen && docsDrawerOpen}
        onClose={() => setDocsDrawerOpen(false)}
        getDocAddress={(slug) => docsVaultAddress({ slug })}
        contextProject={
          selectedProject
            ? {
              slug: selectedProject.slug,
              name: selectedProject.name,
            }
            : null
        }
      />
    </SilentSuspense>
  </>);
}
