import { useCallback, useMemo } from "react";
import { useLocale } from "use-intl";
import {
  deriveCodeLocations,
  heldCount,
  resolveNodeAgentTarget,
  type KnowledgeGraphEdge,
  type KnowledgeGraphNode,
} from "@/entities/knowledge-graph";
import { docsVaultAddress } from "@/entities/docs-vault";
import { useFolderAnswerState } from "@/features/vault-ontology";
import { buildFullDetailGroups, type FullDetailGroups } from "@/widgets/full-detail";
import type { DomainUsage } from "@/widgets/ontology-map";
import type { OpenVaultIdentity } from "@/shared/lib/open-vault/open-vault-protocol";
import { outwardReachInOpenVault } from "@/shared/lib/open-vault/tauri-open-vault-graph";
import type { ConceptIndexView } from "../../lib/index-panel/concept-index-view";
import type { TopologyNodeFocusModel } from "../../lib/inspector/topology-node-focus";
import { useCodeEntry } from "./use-concept-code-reader";
import type { NodeDatasheetDerivation } from "./use-node-datasheet-model";

export interface UseFullDetailModelArgs {
  open: boolean;
  nodeFocus: TopologyNodeFocusModel | null;
  selectedOntologyNode: KnowledgeGraphNode | null;
  insight: { nodes: readonly KnowledgeGraphNode[]; edges: readonly KnowledgeGraphEdge[] } | null;
  /** The concept list, whose counts the rows print; null until it is answered. */
  conceptIndex: ConceptIndexView | null;
  changedSlugs: ReadonlySet<string>;
  nodeBody: { slug: string; raw: string; body: string } | null;
  nodeEditTarget: { vaultSlug: string; mtime?: number } | null;
  vaultScope: string;
  /** The concept's document left the folder while words for it were being typed. */
  documentLost: boolean;
  /** The document left the folder and nothing is being typed: the page shows what it last said. */
  documentGone: boolean;
  /** Off for a folder that is not loaded and for the read-only example. */
  bodyWritable: boolean;
  onSaveExplanation: (next: string) => void | Promise<void>;
  datasheet: NodeDatasheetDerivation["datasheetModel"];
}

export function useFullDetailModel({
  open,
  nodeFocus,
  selectedOntologyNode,
  insight,
  conceptIndex,
  changedSlugs,
  nodeBody,
  nodeEditTarget,
  vaultScope,
  documentLost,
  documentGone,
  bodyWritable,
  onSaveExplanation,
  datasheet,
}: UseFullDetailModelArgs) {
  const activeNodeId = open && nodeFocus && selectedOntologyNode && insight
    ? selectedOntologyNode.id : null;
  const locale = useLocale();
  const askReach = useCallback(
    (at: OpenVaultIdentity) => outwardReachInOpenVault(at, activeNodeId ?? "", locale),
    [activeNodeId, locale],
  );
  const { value: reached, waiting: reachWaiting } = useFolderAnswerState(activeNodeId === null ? null : `outward ${locale} ${activeNodeId}`, askReach);
  const codeLocations = useMemo(
    () => (activeNodeId === null || !insight ? null : deriveCodeLocations(activeNodeId, insight.nodes, insight.edges)),
    [activeNodeId, insight],
  );
  const directGroups = useMemo(() => {
    if (activeNodeId === null || !insight) return null;
    const heldCounts = new Map(conceptIndex?.rows.map((entry) => [entry.node.id, heldCount(entry, conceptIndex.census) ?? 0]));
    return buildFullDetailGroups(activeNodeId, insight.nodes, insight.edges, { changedIds: changedSlugs, heldCounts });
  }, [activeNodeId, insight, conceptIndex, changedSlugs]);
  const domainUsage = datasheet?.nodeId === activeNodeId ? datasheet.domainUsage : null;
  const groups = useMemo(
    () => (directGroups ? { ...directGroups, domainLevel: toDomainLevel(domainUsage) } : null),
    [directGroups, domainUsage],
  );

  const codeEntry = useCodeEntry(activeNodeId !== null && nodeBody ? nodeBody.slug : null);

  return useMemo(() => {
    if (!open) return null;
    if (!nodeFocus || !selectedOntologyNode || !insight || !codeLocations || !groups) return null;
    const slug = nodeFocus.sourceSlug ?? selectedOntologyNode.id;
    const loadedBody = nodeBody && nodeBody.slug === slug ? nodeBody.body : null;
    const bodyMarkdown = loadedBody ?? selectedOntologyNode.summary ?? null;
    const codePath = loadedBody !== null ? codeEntry?.path ?? null : null;
    // Without its own document the link is relabelled "the document that mentions it", not
    // dropped.
    const documentAddress = nodeFocus.ownDocumentSlug
      ? docsVaultAddress({ slug: nodeFocus.ownDocumentSlug })
      : null;
    const mentionDocumentAddress = nodeFocus.mentionedInSlug
      ? docsVaultAddress({ slug: nodeFocus.mentionedInSlug })
      : null;
    const explanationEdit =
      nodeEditTarget &&
      !documentGone &&
      bodyWritable &&
      nodeBody &&
      nodeBody.slug === nodeEditTarget.vaultSlug
        ? {
            onSave: onSaveExplanation,
            document: { vaultScope, slug: nodeBody.slug, title: nodeFocus.title, raw: nodeBody.raw, body: nodeBody.body, mtime: nodeEditTarget.mtime, isGone: documentLost },
          }
        : null;
    return {
      node: {
        id: selectedOntologyNode.id,
        title: nodeFocus.displayTitle,
        fullTitle: nodeFocus.title,
        kind: nodeFocus.kind,
        ownerTitle:
          datasheet?.nodeId === selectedOntologyNode.id ? datasheet.owner?.title ?? null : null,
        slug,
        isGone: documentGone,
        ...(() => {
          const target = resolveNodeAgentTarget(selectedOntologyNode);
          return { agentSlug: target.ref, documented: target.documented };
        })(),
        // Freshness has one source (`use-node-datasheet-model`): the datasheet's result for this node,
        // else the session baseline, or the two surfaces contradict each other.
        fresh:
          datasheet?.nodeId === selectedOntologyNode.id
            ? datasheet.powered
            : changedSlugs.has(selectedOntologyNode.id),
        updatedAtLabel:
          datasheet?.nodeId === selectedOntologyNode.id ? datasheet.updatedAtLabel : null,
        lastEditSubject:
          datasheet?.nodeId === selectedOntologyNode.id ? datasheet.lastEditSubject : null,
        mtimeConflict:
          datasheet?.nodeId === selectedOntologyNode.id ? datasheet.mtimeConflict : false,
      },
      groups,
      reach: { value: reached, waiting: reachWaiting },
      codeLocations,
      codePath,
      isCodePathOwn: codePath !== null && codeEntry?.isOwn === true,
      bodyMarkdown,
      explanationEdit,
      documentAddress,
      mentionDocumentAddress,
    };
  }, [
    open,
    nodeFocus,
    selectedOntologyNode,
    insight,
    reached,
    reachWaiting,
    codeLocations,
    groups,
    changedSlugs,
    nodeBody,
    codeEntry,
    nodeEditTarget,
    vaultScope,
    documentLost,
    documentGone,
    bodyWritable,
    onSaveExplanation,
    datasheet,
  ]);
}

function toDomainLevel(usage: DomainUsage | null): FullDetailGroups["domainLevel"] {
  if (!usage) return null;
  const toLinks = (rows: DomainUsage["usedBy"]) => rows.map((row) => ({ id: row.domainId, title: row.label, links: row.links }));
  return { usedBy: toLinks(usage.usedBy), needs: toLinks(usage.needs) };
}
