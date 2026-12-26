import { IS_CLAUDE_IN_TERMINAL } from '@/shared/config/agent/claude-in-terminal';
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
  'claude-acp': IS_CLAUDE_IN_TERMINAL ? 'Claude Code' : 'Claude Agent',
  cursor: 'Cursor',
  antigravity: 'Antigravity',
  'ontology-atlas-cli': 'Atlas CLI',
};

export function agentDisplayName(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  return ownValue(KNOWN_AGENT_NAMES, trimmed.toLowerCase()) ?? trimmed;
}

/** A list of adapters names each one itself; in a terminal the person's own program runs in its place. */
export const labelAsItRuns = ({ id, label }: { id: string; label: string }): string =>
  (IS_CLAUDE_IN_TERMINAL && id === 'claude-acp' ? 'Claude Code' : label);
