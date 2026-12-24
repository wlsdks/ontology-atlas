/** The calls an agent makes after a change, in order. */
const POST_CHANGE_CALLS = [
  { tool: "query_ontology", arguments: { operation: "health" } },
  { tool: "query_ontology", arguments: { operation: "cycles", maxHops: 8 } },
  { tool: "query_ontology", arguments: { operation: "growth_plan", limit: 20 } },
  { tool: "query_ontology", arguments: { operation: "maintenance_plan", limit: 20 } },
  { tool: "validate_vault", arguments: {} },
];

export function formatAgentPostChangeSyncPacket(): string {
  const payloadLines = POST_CHANGE_CALLS
    .map((payload, index) => `${index + 1}. ${payload.tool}\n${JSON.stringify(payload, null, 2)}`)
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
