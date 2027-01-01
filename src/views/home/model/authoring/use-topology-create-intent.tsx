import type { useTopologyAuthoring } from "./use-topology-authoring";
import type { useTopologyCanvasFocus } from "../use-topology-canvas-focus";

import { useCallback, useEffect, useState } from "react";
import { useLatestRef } from "@/shared/lib/use-latest-ref";
import { firstMapGoesBeside } from "@/shared/lib/vault-folder/project-vault-dir";
import { readArrivalMemory, writeArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory-store";
import { type CreateNodeKind } from "../../ui/create/CreateNodeForm";
import { createDefaultsFromSelection } from "./create-defaults";

interface Options {
  /** Asks where the first map of code goes, in place of writing a concept among it. */
  askForMapIn: (project: string, by: 'hand') => void;
  placeRoot: string | null;
  createNodeIntent: boolean;
  ontologySearchOpen: boolean;
  shortcutsOpen: boolean;
  setOntologySearchOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setShortcutsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setDocsDrawerOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setRouteState: (updater: Partial<import("@/views/home/model/route-state/url-state").HomeRouteState> | ((current: import("@/views/home/model/route-state/url-state").HomeRouteState) => import("@/views/home/model/route-state/url-state").HomeRouteState), options?: import("@/views/home/model/route-state/use-home-route-state").HomeRouteStateUpdateOptions | undefined) => void;
  topologyCanvasFocus: Pick<ReturnType<typeof useTopologyCanvasFocus>, "setFullDetailSlug">;
  topologyAuthoring: Pick<ReturnType<typeof useTopologyAuthoring>, "canCreateNode" | "createNodeOpen" | "setCreateNodeOpen" | "createSelection" | "firstKindToMake">;
}

export interface CreateNodeDefaults {
  kind: CreateNodeKind;
  parent: string;
  opening: number;
}

export function useTopologyCreateIntent({
  askForMapIn, placeRoot, createNodeIntent, ontologySearchOpen, shortcutsOpen, setOntologySearchOpen,
  setShortcutsOpen, setDocsDrawerOpen, setRouteState, topologyAuthoring, topologyCanvasFocus
}: Options) {
  const { canCreateNode, createNodeOpen, setCreateNodeOpen, createSelection, firstKindToMake } = topologyAuthoring;
  const { setFullDetailSlug } = topologyCanvasFocus;

  const createNodePending = createNodeIntent && !canCreateNode;
  // The create card sits beside the map like the concept panel, so only a pending create dims it.
  const topologyCreateNodeBlockingActive = createNodePending;
  const topologyBlockingOverlayState = createNodePending
      ? "create-node-pending-vault"
      : ontologySearchOpen
        ? "global-search"
        : shortcutsOpen
          ? "shortcuts"
          : "none";
  const topologyBlockingOverlayActive = topologyBlockingOverlayState !== "none";
  // A card left open stands again when the map is returned to, so what it opened with is kept beside that.
  const openedWithMemory = placeRoot && `${placeRoot}:create-card-opened-with`;
  const [createNodeDefaults, setCreateNodeDefaults] = useState<CreateNodeDefaults>(
    () => (openedWithMemory ? readArrivalMemory<CreateNodeDefaults>(openedWithMemory) : undefined) ?? { kind: "capability", parent: "", opening: 0 },
  );
  useEffect(() => {
    if (openedWithMemory) writeArrivalMemory(openedWithMemory, createNodeDefaults);
  }, [createNodeDefaults, openedWithMemory]);
  /* Opens the form: this page's own state, so the address's ask can open it while rendering. */
  const openCreateForm = (overrides: Partial<Omit<CreateNodeDefaults, "opening">> = {}) => {
    const defaults = { ...createDefaultsFromSelection(createSelection, firstKindToMake), ...overrides };
    setCreateNodeDefaults((current) => ({ ...defaults, opening: current.opening + 1 }));
    setOntologySearchOpen(false);
    setShortcutsOpen(false);
    setDocsDrawerOpen(false);
    setFullDetailSlug(null);
    setCreateNodeOpen(true);
  };
  const askedFor = placeRoot !== null && firstMapGoesBeside(placeRoot) ? placeRoot : null;
  const beginConcept = (overrides: Partial<Omit<CreateNodeDefaults, "opening">>) => (askedFor === null ? openCreateForm(overrides) : askForMapIn(askedFor, 'hand'));
  const beginConceptRef = useLatestRef(beginConcept);
  const leaveIntents = useCallback(() => setRouteState((current) => ({
    ...current,
    createNodeIntent: false,
    meaningEditorIntent: false,
    meaningEditParam: null,
  }), { replace: true }), [setRouteState]);
  const openCreateNode = useCallback((overrides: Partial<Omit<CreateNodeDefaults, "opening">> = {}) => {
    beginConceptRef.current(overrides);
    leaveIntents();
  }, [beginConceptRef, leaveIntents]);
  const openCreateNodeWithKind = useCallback(
    (kind: CreateNodeKind) => openCreateNode({ kind, parent: "" }),
    [openCreateNode],
  );
  const openSearch = useCallback(() => setOntologySearchOpen(true), [setOntologySearchOpen]);
  /*
   * The address asks for the form (`createNodeIntent`): it opens in the render that first reads the
   * ask with a folder able to take it, React's "adjusting state when a prop changes". Each ask opens
   * it once, and then leaves the address, so a Back never opens a card that was closed.
   */
  const createAsked = createNodeIntent && canCreateNode;
  const [answeredCreateAsk, setAnsweredCreateAsk] = useState(false);
  if (answeredCreateAsk !== createAsked) {
    setAnsweredCreateAsk(createAsked);
    if (createAsked && !createNodeOpen && askedFor === null) openCreateForm();
  }
  useEffect(() => {
    if (!createAsked) return;
    if (askedFor !== null) askForMapIn(askedFor, 'hand');
    leaveIntents();
  }, [askForMapIn, askedFor, createAsked, leaveIntents]);
  return {
    topologyBlockingOverlayState, createNodePending, topologyBlockingOverlayActive, createNodeDefaults,
    topologyCreateNodeBlockingActive, openCreateNodeWithKind, openCreateNode, openSearch,
  };
}
