import type { ReactNode } from "react";

import { AtlasGitPanel, useStaleConcepts, type RemoteAction } from "@/widgets/atlas-git-panel";

import { useOntologyGraph } from "../model/use-ontology-graph";

/** The folder's documents. The graph and the evidence walk are read here, so the other tab never pays for them. */
export function OntologyTab(props: {
  vaultPath: string;
  remoteBusy: RemoteAction | null;
  lastFetchMs: number | null;
  standing: string;
  onWritten: () => void;
  unreadable: (reason: string | null, retry: () => void) => ReactNode;
}) {
  const graph = useOntologyGraph();
  const staleIds = useStaleConcepts(graph?.nodes);
  return <AtlasGitPanel {...props} graph={graph} staleIds={staleIds} className="flex-1" />;
}
