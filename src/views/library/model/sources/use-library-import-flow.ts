import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { useTranslations } from "use-intl";

import { useVaultConnectors } from "@/features/mcp-connectors";
import { useNavigate } from '@tanstack/react-router';
import { DESTINATION_ADDRESS, MCP_CONNECTORS_ADDRESS } from "@/shared/config/destinations";
import { clearLibraryImportRequest, pendingLibraryImport, type ImportDestination } from "@/shared/lib/library-import/destination";
import { isRouteCrossfadeRunning, navigateWithViewTransition, subscribeRouteCrossfade } from "@/shared/lib/navigation/route-view-transition";
import type { useToast } from "@/shared/ui";
import { docsVaultAddress } from "@/entities/docs-vault";

/**
 * The import dialog's state and the doors out of it. An import asked for from Planning arrives
 * through a route crossfade, so the dialog rises only once the pane has settled.
 */
export function useLibraryImportFlow({ handle, t, toast }: {
  handle: FileSystemDirectoryHandle | null;
  t: ReturnType<typeof useTranslations<"library">>;
  toast: ReturnType<typeof useToast>;
}) {
  const [importOpen, setImportOpen] = useState(() => pendingLibraryImport() !== null);
  const [importDestination, setImportDestination] = useState<ImportDestination>(() => pendingLibraryImport() ?? "sources");
  const connectors = useVaultConnectors(handle);
  const navigate = useNavigate({ from: '/$locale' });
  const openConcept = useCallback((slug: string) => {
    const address = docsVaultAddress({ slug, collection: "ontology" });
    navigateWithViewTransition(address, () => void navigate(address));
  }, [navigate]);
  const openImport = useCallback(() => { setImportDestination("sources"); setImportOpen(true); }, []);
  const openPlanning = useCallback(() => { navigateWithViewTransition(DESTINATION_ADDRESS.planning, () => void navigate(DESTINATION_ADDRESS.planning)); }, [navigate]);
  const openConnectorSettings = useCallback(() => { navigateWithViewTransition(MCP_CONNECTORS_ADDRESS, () => void navigate(MCP_CONNECTORS_ADDRESS)); }, [navigate]);
  const routeCrossfading = useSyncExternalStore(subscribeRouteCrossfade, isRouteCrossfadeRunning, () => false);
  const importHeadsToPlanningRef = useRef(false);
  const offerPlanningAfterImport = useCallback(() => {
    if (!importHeadsToPlanningRef.current) return;
    importHeadsToPlanningRef.current = false;
    toast.show(t("sources.importedToPlanning"), "success", { label: t("sources.openPlanning"), onClick: openPlanning });
  }, [openPlanning, t, toast]);
  useEffect(() => { clearLibraryImportRequest(); }, []);
  return {
    importOpen, setImportOpen, importDestination, connectors, routeCrossfading, importHeadsToPlanningRef,
    openConcept, openImport, openPlanning, openConnectorSettings, offerPlanningAfterImport,
  };
}
