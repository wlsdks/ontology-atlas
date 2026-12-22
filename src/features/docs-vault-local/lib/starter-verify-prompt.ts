import { quotedLine } from '@/shared/lib/agent-request/data-block';

/**
 * The read-first check handed to an agent. Every step is an MCP call: a person with only the
 * installed app has no terminal command to fall back on, and connecting is the app's job.
 */
export function buildOntologyStarterAgentVerifyPrompt(
  vaultPath?: string | null,
): string {
  return [
    'Use the ontology-atlas MCP server to run validate_vault, then query_ontology({ "operation": "workspace_brief" }), then query_ontology({ "operation": "agent_brief" }).',
    ...(vaultPath ? [`The ontology folder is ${quotedLine(vaultPath)}.`] : []),
    'Tell me whether this vault is readable and the write tools are available before proposing changes.',
    'If the ontology-atlas MCP tools are not available, stop and tell me: I connect you in the Ontology Atlas app (open Agents and press Connect in your agent\'s MCP column), then restart you.',
    'After any non-trivial code change, sync docs/ontology before finishing when the change introduces or renames a domain, capability, element, or relation. Skip sync for typos, comments, one-line style, lint config, or fixture-only changes.',
    'Do not write to the ontology until those read-first checks succeed.',
  ].join(' ');
}

export const ONTOLOGY_STARTER_AGENT_VERIFY_PROMPT = buildOntologyStarterAgentVerifyPrompt();

export const ONTOLOGY_POST_CHANGE_SYNC_LINES = [
  'Post-change ontology sync:',
  '- If a code change introduces or renames a domain, capability, element, or relation, sync docs/ontology before finishing.',
  '- Write through the MCP tools (add_concepts, add_relations, patch_concept), then call validate_vault.',
  '- Skip sync for typos, comments, one-line style, lint config, or fixture-only changes.',
];
