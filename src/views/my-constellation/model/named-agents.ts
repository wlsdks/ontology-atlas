import type { NamedAgent } from '@/shared/contract/agent-harness';

/** Product names, which no language translates, and their bundled marks. */
export const NAMED_AGENTS: Readonly<Record<NamedAgent, { name: string; mark: string }>> = {
  claude: { name: 'Claude', mark: '/acp-icons/claude-acp.svg' },
  codex: { name: 'Codex', mark: '/acp-icons/codex-acp.svg' },
  cursor: { name: 'Cursor', mark: '/acp-icons/cursor.svg' },
  copilot: { name: 'Copilot', mark: '/acp-icons/github-copilot-cli.svg' },
  gemini: { name: 'Gemini', mark: '/acp-icons/gemini.svg' },
};
