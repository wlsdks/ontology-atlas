import type { KnowledgeGraphEdge, KnowledgeGraphNode } from "../../model";
import type { OntologyTreeBuildResult } from "./ontology-tree-node";

type AgentReadinessStatus = "ready" | "needs-links" | "needs-shape";
type AgentReadinessActionKey =
  | "resolveUnknown"
  | "addConcepts"
  | "linkOrphans"
  | "addRelations"
  | "inspectHubs"
  | "syncAfterChanges";

export interface AgentReadinessSummary {
  status: AgentReadinessStatus;
  score: number;
  meaningfulNodes: number;
  relationCount: number;
  unknownNodes: number;
  orphanCount: number;
  hubCount: number;
  averageDegree: number;
  actionKeys: AgentReadinessActionKey[];
}

export interface AgentReadinessToolCall {
  tool: string;
  arguments: Record<string, unknown>;
}

/** The dogfood vault's MCP walk: one request per entry in `scripts/lib/dogfood-walk/walk-requests.mjs`. */
export const DOGFOOD_MCP_WALK_COMMAND = "pnpm dogfood:walk";
export const DOGFOOD_MCP_WALK_CHECK_COUNT = 86;

const AGENT_READINESS_TOOLS = new Set([
  "analyze_repo_structure",
  "infer_imports",
  "list_concepts",
  "query_ontology",
  "validate_vault",
]);

const AGENT_READINESS_QUERY_OPERATIONS = new Set([
  "agent_brief",
  "blast_radius",
  "cycles",
  "growth_plan",
  "health",
  "maintenance_plan",
  "match_nodes",
  "node_profile",
  "recommend_relations",
  "relation_check",
  "workspace_brief",
]);

const ACTION_PAYLOADS: Record<AgentReadinessActionKey, AgentReadinessToolCall[]> = {
  resolveUnknown: [
    { tool: "query_ontology", arguments: { operation: "match_nodes", kind: "unknown", limit: 20 } },
    { tool: "list_concepts", arguments: { mentions: "<unknown-title-or-slug>" } },
  ],
  addConcepts: [
    { tool: "analyze_repo_structure", arguments: {} },
    { tool: "query_ontology", arguments: { operation: "recommend_relations", kind: "domain", limit: 20 } },
  ],
  linkOrphans: [
    { tool: "query_ontology", arguments: { operation: "match_nodes", hasIncoming: false, limit: 20 } },
    { tool: "query_ontology", arguments: { operation: "recommend_relations", limit: 20 } },
  ],
  addRelations: [
    { tool: "infer_imports", arguments: { maxFiles: 5000 } },
    { tool: "query_ontology", arguments: { operation: "relation_check", from: "<from-slug>", to: "<to-slug>", type: "depends_on" } },
  ],
  inspectHubs: [
    { tool: "query_ontology", arguments: { operation: "workspace_brief" } },
    { tool: "query_ontology", arguments: { operation: "node_profile", slug: "<hub-slug>", depth: 2, limit: 12 } },
    { tool: "query_ontology", arguments: { operation: "blast_radius", slug: "<hub-slug>", depth: 2, direction: "incoming" } },
  ],
  syncAfterChanges: [
    { tool: "query_ontology", arguments: { operation: "health" } },
    { tool: "query_ontology", arguments: { operation: "cycles", maxHops: 8 } },
    { tool: "query_ontology", arguments: { operation: "growth_plan", limit: 20 } },
    { tool: "query_ontology", arguments: { operation: "maintenance_plan", limit: 20 } },
    { tool: "validate_vault", arguments: {} },
  ],
};

export function formatAgentPostChangeSyncPacket(): string {
  const payloadLines = ACTION_PAYLOADS.syncAfterChanges
    .map((payload, index) => `${index + 1}. ${payload.tool}\n${formatPayload(payload)}`)
    .join("\n\n");

  return [
    "# Post-change ontology sync gate",
    "",
    "Run this after a non-trivial code change before handing work to Claude Code, Codex, or another collaborator.",
    "",
    "## Run when",
    "- a domain, capability, element, or relation was introduced, renamed, split, merged, or made more explicit",
    "- a UI, CLI, MCP, or docs change changes what this codebase is or how an agent should navigate it",
    "- a vault write landed and the next agent needs the same graph health evidence",
    "",
    "## MCP",
    payloadLines,
    "",
    "## Skip when",
    "- typo-only, comment-only, one-line style, lint config, or test fixture changes with no ontology shape change",
  ].join("\n");
}

export function validateAgentReadinessToolCall(payload: AgentReadinessToolCall): string[] {
  const issues: string[] = [];
  if (!AGENT_READINESS_TOOLS.has(payload.tool)) {
    issues.push(`unsupported readiness MCP tool: ${payload.tool}`);
  }
  if (payload.tool === "query_ontology") {
    const operation = payload.arguments.operation;
    if (typeof operation !== "string" || !AGENT_READINESS_QUERY_OPERATIONS.has(operation)) {
      issues.push(`unsupported readiness query_ontology operation: ${String(operation)}`);
    }
  }
  if (payload.tool === "list_concepts") {
    const mentions = payload.arguments.mentions;
    if (mentions !== undefined && (typeof mentions !== "string" || mentions.trim() === "")) {
      issues.push("list_concepts.mentions must be a non-empty string");
    }
  }
  return issues;
}

function formatPayload(payload: AgentReadinessToolCall): string {
  const issues = validateAgentReadinessToolCall(payload);
  if (issues.length > 0) {
    throw new Error(`Invalid agent readiness MCP payload: ${issues.join("; ")}`);
  }
  return JSON.stringify(payload, null, 2);
}

const MEANINGFUL_KINDS = new Set(["domain", "capability", "element", "unknown"]);

export function buildAgentReadinessSummary(
  nodes: readonly KnowledgeGraphNode[],
  edges: readonly KnowledgeGraphEdge[],
  tree: Pick<OntologyTreeBuildResult, "orphans">,
): AgentReadinessSummary {
  const meaningfulNodes = nodes.filter((node) => MEANINGFUL_KINDS.has(node.kind)).length;
  const unknownNodes = nodes.filter((node) => node.kind === "unknown").length;
  const orphanCount = tree.orphans.length;
  const relationCount = edges.length;
  const degreeByNode = new Map(nodes.map((node) => [node.id, 0]));

  for (const edge of edges) {
    if (edge.from === edge.to) {
      if (degreeByNode.has(edge.from)) {
        degreeByNode.set(edge.from, (degreeByNode.get(edge.from) ?? 0) + 1);
      }
      continue;
    }
    if (degreeByNode.has(edge.from)) {
      degreeByNode.set(edge.from, (degreeByNode.get(edge.from) ?? 0) + 1);
    }
    if (degreeByNode.has(edge.to)) {
      degreeByNode.set(edge.to, (degreeByNode.get(edge.to) ?? 0) + 1);
    }
  }

  const hubCount = [...degreeByNode.values()].filter((degree) => degree >= 3).length;
  const averageDegree =
    nodes.length > 0 ? Math.round((relationCount * 2 * 10) / nodes.length) / 10 : 0;

  let score = 0;
  if (meaningfulNodes >= 3) score += 25;
  if (relationCount >= Math.max(1, meaningfulNodes - 1)) score += 25;
  if (orphanCount === 0) score += 20;
  if (unknownNodes === 0) score += 15;
  if (hubCount > 0) score += 15;

  const status: AgentReadinessStatus =
    unknownNodes > 0 || meaningfulNodes < 3
      ? "needs-shape"
      : orphanCount > 0 || relationCount === 0
        ? "needs-links"
        : "ready";
  const actionKeys: AgentReadinessActionKey[] = [];
  if (unknownNodes > 0) actionKeys.push("resolveUnknown");
  if (meaningfulNodes < 3) actionKeys.push("addConcepts");
  if (orphanCount > 0) actionKeys.push("linkOrphans");
  if (relationCount < Math.max(1, meaningfulNodes - 1)) actionKeys.push("addRelations");
  if (actionKeys.length === 0) {
    actionKeys.push("inspectHubs", "syncAfterChanges");
  }

  return {
    status,
    score,
    meaningfulNodes,
    relationCount,
    unknownNodes,
    orphanCount,
    hubCount,
    averageDegree,
    actionKeys,
  };
}
