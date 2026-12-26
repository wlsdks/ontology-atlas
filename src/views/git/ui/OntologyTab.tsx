import type { ReactNode } from "react";

import { AtlasGitPanel, useConceptCodeStates, type RemoteAction } from "@/widgets/atlas-git-panel";

import { useOntologyGraph } from "../model/use-ontology-graph";

/** The folder's documents. The graph and the evidence walk are read here, so the other tab never pays for them. */
export function OntologyTab(props: {
  vaultPath: string;
  remoteBusy: RemoteAction | null;
  lastFetchMs: number | null;
  standing: string;
  onWritten: () => void;
  listSeat: HTMLElement | null;
  unreadable: (reason: string | null, retry: () => void) => ReactNode;
}) {
  const graph = useOntologyGraph();
  const codeStates = useConceptCodeStates(graph?.nodes);
  return <AtlasGitPanel {...props} graph={graph} codeStates={codeStates} className="flex-1" />;
}
