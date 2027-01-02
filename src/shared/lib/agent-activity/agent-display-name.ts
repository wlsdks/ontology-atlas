import { ownValue } from '@/shared/lib/own-value';

/**
 * Activity logs retain the exact client/runtime identifier for audit. The UI
 * uses the product name a person recognizes; storage remains byte-for-byte raw.
 */
const KNOWN_AGENT_NAMES: Readonly<Record<string, string>> = {
  'codex-mcp-client': 'Codex',
  codex: 'Codex',
  'codex-acp': 'Codex',
  claude: 'Claude Code',
  'claude-code': 'Claude Code',
  'claude-mcp-client': 'Claude Code',
  'claude-acp': 'Claude Code',
  cursor: 'Cursor',
  antigravity: 'Antigravity',
  agy: 'Antigravity',
  copilot: 'GitHub Copilot',
  opencode: 'OpenCode',
  'ontology-atlas-cli': 'Atlas CLI',
};

export function agentDisplayName(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  return ownValue(KNOWN_AGENT_NAMES, trimmed.toLowerCase()) ?? trimmed;
}

const LISTED_AS: Readonly<Record<string, string>> = { 'claude-code': 'claude-acp', codex: 'codex-acp', antigravity: 'antigravity-acp' };

/** The id the bundled agent list has for an agent that goes by its own here. */
export const listedAgentId = (id: string): string => ownValue(LISTED_AS, id) ?? id;

/** The registry names the agent it lists; the person's own program runs in its place. */
export const labelAsItRuns = ({ id, label }: { id: string; label: string }): string =>
  id === 'claude-acp' ? 'Claude Code' : label;
