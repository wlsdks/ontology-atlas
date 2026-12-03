import { useCallback, useState, useSyncExternalStore } from "react";

import { useVaultConnectors } from "@/features/mcp-connectors";
import { useNavigate } from '@tanstack/react-router';
import { MCP_CONNECTORS_ADDRESS } from "@/shared/config/destinations";
import { isRouteCrossfadeRunning, navigateWithViewTransition, subscribeRouteCrossfade } from "@/shared/lib/navigation/route-view-transition";
import { docsVaultAddress } from "@/entities/docs-vault";

/** The import dialog's state and the doors out of it. */
export function useLibraryImportFlow({ handle }: { handle: FileSystemDirectoryHandle | null }) {
  const [importOpen, setImportOpen] = useState(false);
  const connectors = useVaultConnectors(handle);
  const navigate = useNavigate({ from: '/$locale' });
  const openConcept = useCallback((slug: string) => {
    const address = docsVaultAddress({ slug, collection: "ontology" });
    navigateWithViewTransition(address, () => void navigate(address));
  }, [navigate]);
  const openImport = useCallback(() => setImportOpen(true), []);
  const openConnectorSettings = useCallback(() => { navigateWithViewTransition(MCP_CONNECTORS_ADDRESS, () => void navigate(MCP_CONNECTORS_ADDRESS)); }, [navigate]);
  const routeCrossfading = useSyncExternalStore(subscribeRouteCrossfade, isRouteCrossfadeRunning, () => false);
  return { importOpen, setImportOpen, connectors, routeCrossfading, openConcept, openImport, openConnectorSettings };
}
