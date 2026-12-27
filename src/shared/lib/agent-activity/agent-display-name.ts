import { ownValue } from '@/shared/lib/own-value';

/**
 * Activity logs retain the exact client/runtime identifier for audit. The UI
 * uses the product name a person recognizes; storage remains byte-for-byte raw.
 */
const KNOWN_AGENT_NAMES: Readonly<Record<string, string>> = {
  'codex-mcp-client': 'Codex',
  codex: 'Codex',
  'codex-acp': 'Codex',
  'claude-code': 'Claude Code',
  'claude-mcp-client': 'Claude Code',
  'claude-acp': 'Claude Code',
  cursor: 'Cursor',
  antigravity: 'Antigravity',
  'ontology-atlas-cli': 'Atlas CLI',
};

export function agentDisplayName(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  return ownValue(KNOWN_AGENT_NAMES, trimmed.toLowerCase()) ?? trimmed;
}

/** The registry names the agent it lists; the person's own program runs in its place. */
export const labelAsItRuns = ({ id, label }: { id: string; label: string }): string =>
  id === 'claude-acp' ? 'Claude Code' : label;
