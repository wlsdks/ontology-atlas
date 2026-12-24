import { describe, expect, it } from 'vitest';
import {
  buildAgentSetupCopyText,
  buildAgentSetupPacket,
  type AgentSetupCopyKey,
} from './agent-setup-packets';

const VAULT_PATH = '/Users/me/My Vault';

describe('buildAgentSetupPacket', () => {
  it('says the vault path came from the app only when it is known', () => {
    expect(buildAgentSetupPacket('notes', VAULT_PATH)).toContain(
      'came from the installed desktop app',
    );
    expect(buildAgentSetupPacket('notes')).toContain(
      'Replace every <absolute path...> placeholder',
    );
  });

  it('hands an agent at another root everything it needs to connect, prove it and keep the map in step', () => {
    const packet = buildAgentSetupPacket('team-vault');
    for (const line of [
      'Agent root: <absolute path to your codebase root>',
      'Ontology vault: `<absolute path to your team-vault folder>`',
      'connection_info reports the current toolCount',
      'tools/list includes finalize_project_meaning and query_ontology',
      'query_ontology({"operation":"workspace_brief","limit":5})',
      'query_ontology({"operation":"match_nodes","kind":"capability","sort":"degree","limit":10})',
      'Post-change ontology sync:',
      "open Agents and press Connect in your agent's MCP column",
      '2. Restart Claude Code / Cursor / Codex from the agent root.',
      'docs/AGENT-GRAPH-WORKFLOW.md',
      'mcp/src/index.js',
      '[mcp_servers.ontology-atlas]',
      'codex mcp add ontology-atlas',
    ]) {
      expect(packet).toContain(line);
    }
    expect(packet).not.toContain('--verify-fallbacks');
  });
});

describe('buildAgentSetupCopyText', () => {
  const keys: AgentSetupCopyKey[] = [
    'verifyPrompt',
    'setupPacket',
    'postChangeSync',
    'firstContactProof',
    'configTemplate',
    'codexTemplate',
    'codexMcpAddCommand',
  ];

  it('builds non-empty text for every chip', () => {
    for (const key of keys) {
      expect(buildAgentSetupCopyText(key, 'notes', VAULT_PATH).trim()).not.toBe('');
    }
  });

  it('fills the absolute vault path into the path-aware packets', () => {
    for (const key of ['setupPacket', 'firstContactProof'] as const) {
      expect(buildAgentSetupCopyText(key, 'notes', VAULT_PATH)).toContain(VAULT_PATH);
    }
  });

  it('keeps the two root templates free of the vault path', () => {
    expect(buildAgentSetupCopyText('configTemplate', 'notes', VAULT_PATH)).not.toContain(
      VAULT_PATH,
    );
    expect(buildAgentSetupCopyText('codexTemplate', 'notes', VAULT_PATH)).not.toContain(
      VAULT_PATH,
    );
  });

  it('hands an agent MCP calls and app steps, never a source-checkout command', () => {
    for (const key of keys) {
      expect(buildAgentSetupCopyText(key, 'notes', VAULT_PATH)).not.toMatch(
        /\$ATLAS|cli\/src\/index\.mjs/,
      );
    }
  });
});
