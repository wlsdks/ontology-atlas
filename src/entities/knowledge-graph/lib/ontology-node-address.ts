import type { AppAddress } from "@/shared/lib/navigation/app-address";
import type { KnowledgeGraphNode } from "../model";
import { translateOntologyDeeplinkToTopologyParam } from "./translate-ontology-deeplink";

/** A node through `/ontology/?node=`, the retired address every old link still resolves through. */
export function ontologyNodeAddress(
  nodeId: string,
  options?: { ask?: string },
): AppAddress {
  // Only the ask kind travels in the URL; the destination writes the sentence in its language.
  return {
    to: "/$locale/ontology/",
    search: options?.ask ? { node: nodeId, [ONTOLOGY_DEEPLINK_ASK_KEY]: options.ask } : { node: nodeId },
  };
}

export const BUSINESS_FLOW_ASK_VALUE = "business-flow";

/** The kind of opening line for the agent; stripped from the address on arrival. */
export const ONTOLOGY_DEEPLINK_ASK_KEY = "ask";

const TOPOLOGY_RETURN_MARKER_PATTERN = /^topology:(.+)$/;

/** The map node to return to from `/docs/`; full-detail state is not addressable, so the node is selected. */
export function buildTopologyReturnMarker(nodeId: string): string {
  return `topology:${translateOntologyDeeplinkToTopologyParam(nodeId)}`;
}

export function parseTopologyReturnMarker(
  raw: string | null | undefined,
): string | null {
  if (!raw) return null;
  const match = TOPOLOGY_RETURN_MARKER_PATTERN.exec(raw);
  return match ? match[1] : null;
}

export function topologyReturnAddress(nodeId: string): AppAddress {
  return { to: "/$locale/topology/", search: { p: translateOntologyDeeplinkToTopologyParam(nodeId) } };
}

const KIND_TO_VAULT_FOLDER: Record<string, string> = {
  domain: "domains",
  capability: "capabilities",
  element: "elements",
};

export function resolveOntologyBuilderNodeSlugFromGraphId(nodeId: string): string {
  const normalized = nodeId.trim().replace(/^\/+/, "").replace(/^ontology\//, "");
  if (!normalized) return normalized;
  if (normalized.includes("/")) return normalized;

  const [kind, ...tailParts] = normalized.split(":");
  const tail = tailParts.join(":").trim();
  if (!tail) return normalized;
  if (kind === "project") return tail;

  const folder = KIND_TO_VAULT_FOLDER[kind];
  return folder ? `${folder}/${tail}` : normalized;
}

export function topologyMeaningEditorNodeAddress(nodeId: string): AppAddress {
  return {
    to: "/$locale/topology/",
    search: { p: translateOntologyDeeplinkToTopologyParam(nodeId), workbench: "edit" },
  };
}

export type MeaningEditRelation = "isA" | "dependsOn" | "contains" | "relates";
const MEANING_EDIT_RELATIONS: readonly MeaningEditRelation[] = [
  "isA",
  "dependsOn",
  "contains",
  "relates",
];

/** A map edge type → editable relation, or null so no dead edit affordance is shown. */
export function meaningEditRelationForEdgeType(
  edgeType: string,
): MeaningEditRelation | null {
  switch (edgeType) {
    case "is_a":
      return "isA";
    case "depends_on":
    case "dependencies":
      return "dependsOn";
    case "contains":
      return "contains";
    case "related_to":
    case "relates":
    case "uses":
    case "implements":
      return "relates";
    default:
      return null;
  }
}

const ONTOLOGY_MEANING_EDIT_KEY = "edit";

/**
 * Whether the `from` node's document declares the edge. A `contains` derived from a child's
 * `domain:` is authored by `to` and cannot be edited as `contains`.
 */
export function edgeAuthoredByFromNode(
  declaredBySlug: string | null | undefined,
  fromEvidenceSlug: string | null | undefined,
): boolean {
  if (!declaredBySlug || !fromEvidenceSlug) return false;
  const a = declaredBySlug.replace(/^ontology\//, "").trim();
  const b = fromEvidenceSlug.replace(/^ontology\//, "").trim();
  return a !== "" && a === b;
}

export function topologyMeaningEditorEdgeAddress(
  fromId: string,
  toId: string,
  relation: MeaningEditRelation,
): AppAddress {
  const focal = translateOntologyDeeplinkToTopologyParam(fromId);
  const target = translateOntologyDeeplinkToTopologyParam(toId);
  return {
    to: "/$locale/topology/",
    search: { p: focal, workbench: "edit", [ONTOLOGY_MEANING_EDIT_KEY]: `${relation}:${target}` },
  };
}

export function topologyMeaningCreateAddress(): AppAddress {
  return { to: "/$locale/topology/", search: { workbench: "create" } };
}

export function parseOntologyMeaningEditParam(
  raw: string | null | undefined,
): { relation: MeaningEditRelation; targetId: string } | null {
  if (!raw) return null;
  const colon = raw.indexOf(":");
  if (colon <= 0) return null;
  const relation = raw.slice(0, colon);
  const targetId = raw.slice(colon + 1).trim();
  if (!targetId) return null;
  if (!MEANING_EDIT_RELATIONS.includes(relation as MeaningEditRelation)) return null;
  return { relation: relation as MeaningEditRelation, targetId };
}

export function resolveOntologyBuilderNodeSlug(
  node: KnowledgeGraphNode,
): string {
  if (node.kind === "project" && node.id.startsWith("project:")) {
    return resolveOntologyBuilderNodeSlugFromGraphId(node.id);
  }

  const sourceSlug = node.evidenceIds[0]?.replace(/^ontology\//, "").trim();
  if (sourceSlug) return sourceSlug;

  return resolveOntologyBuilderNodeSlugFromGraphId(node.id);
}
